begin;
set local lock_timeout='1s';
set local statement_timeout='8s';

create function prod_private.receiving_due_v220(raw text, business_day date)
returns boolean language sql stable set search_path=pg_catalog,pg_temp as $$
  select prod_private.prod_intercompany_request_date(nullif(btrim(raw),'')) between business_day and business_day+13
$$;
revoke all on function prod_private.receiving_due_v220(text,date) from public,anon,authenticated;

create function public.prod_gnc_read_replenishment_board_v220(p_include_history boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  board jsonb:=public.prod_gnc_read_replenishment_board(p_include_history);
  today date:=(now() at time zone 'America/Chicago')::date;
  result jsonb;
begin
  with lines as materialized (
    select value as po, ordinality as ord from jsonb_array_elements(board->'rows') with ordinality
  ), open_orders as materialized (
    select s.* from public.prod_gnc_soc_orders_reserves s
    where s.warehouse_id='10-PH' and s.record_kind='ORDER' and s.completed is not true
      and nullif(btrim(s.planstart),'') is not null and s.itemcode in (select po->>'itemcode' from lines)
      and regexp_replace(upper(coalesce(s.stagename,'')),'[^A-Z]','','g') not in
        ('CC','DR','CANCELLED','CANCELED','COMPLETE','COMPLETED','SHIPPED','SHIPPEDCOMPLETED','VOID')
      and upper(btrim(coalesce(s.step,''))) not in ('COMPLETE','COMPLETED','CANCELLED','CANCELED','VOID')
  ), demand as (
    select s.itemcode, sum(greatest(0,prod_private.prod_stock_quantity(s.quantityordered)
      -coalesce(prod_private.prod_stock_quantity(s.quantityshipped),0))) as qty
    from open_orders s where prod_private.receiving_due_v220(s.planstart,today) group by s.itemcode
  )
  select coalesce(jsonb_agg(l.po || jsonb_build_object(
      'demand_14_days',coalesce(d.qty,0),'source_file_id',p.payload->>'source_file_id')
      order by coalesce(d.qty,0) desc,l.ord),'[]'::jsonb) into result
  from lines l join public.prod_gnc_fulfillment_work p on p.id::text=l.po->>'po_id'
    and p.record_kind='HL_PO_STAGING' and p.origin_farm=l.po->>'origin_farm'
  left join demand d on d.itemcode=p.itemcode;
  if jsonb_array_length(result)<>jsonb_array_length(board->'rows') then
    raise exception 'Receiving source changed during read';
  end if;
  return jsonb_set(board,'{rows}',result);
end;
$$;
revoke all on function public.prod_gnc_read_replenishment_board_v220(boolean) from public,anon;
grant execute on function public.prod_gnc_read_replenishment_board_v220(boolean) to authenticated;
commit;
