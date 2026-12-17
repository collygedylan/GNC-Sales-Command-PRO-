-- Step 4C. Install the three scripts in order in one transaction.
set local lock_timeout='5s';
set local statement_timeout='120s';
set local search_path=public,extensions;

-- The installer compares the full restored row digests under these locks.
lock table public.ph_drive_mode_history,
    public.ph_reserves_history,
    public.ph_orders_history,
    private.erp_order_history_rows_v3046,
    private.erp_drive_typed_rows_v3077 in share mode;
lock table private.erp_soc_history_jobs_v3046 in share mode;

-- Legacy RPC identities, rep ownership and evidence are not workbook keys.
-- Keep just the fields used by the archive and closed-order readers. New
-- order facts come from the published farm master, through the existing seal.
create table prod_private.archive_lines (
    dataset text not null check (dataset in ('ORDER','RESERVE','DRIVE')),
    line_key text not null, farm_code text, last_seen_date date, source_file_name text,
    report_date text, sales_rep_profile_id uuid, sales_rep text, sales_rep_code text,
    customer_name text, customer_id text, consignee_name text, consignee_id text,
    folder_key text, order_number text, invoice_number text, order_date timestamptz,
    tripnumber text, dock_num text, drop_num text, planstart text, ship_date date,
    order_status text, hold_reason text, itemcode text, commonname text, contsize text,
    lotcode text, locationcode text, quantity numeric, shipped_qty numeric, open_qty numeric,
    unit_price numeric, unit_list_price numeric, ledger_list_price numeric,
    line_dollar_value numeric default 0, realized_price numeric, freight numeric,
    landed numeric, drop_weight numeric, checker text, inspector text, mistake text,
    item_check_status text, dock_status text, issue_status text, issue_note text, issue_photos jsonb,
    spec text, caliper text, av_note text, pick_note text, sales_note text,
    hold_stop_code text, hold_stop_reason text, on_hand numeric, available_qty numeric,
    open_stock numeric, photos jsonb default '[]', photo_url text, photo_date text,
    source_unique_id text, season text, loc_match_pct numeric, loc_photo_match numeric,
    archive_reason text, archived_at timestamptz default now(), updated_at timestamptz default now(),
    search_text text not null, published boolean not null default false,
    primary key(dataset,line_key)
);
alter table prod_private.archive_lines enable row level security;
revoke all on prod_private.archive_lines from public,anon,authenticated,service_role;
grant select on prod_private.archive_lines to authenticated,service_role;
create policy archive_published_scope on prod_private.archive_lines for select to authenticated
using (published and dataset in ('ORDER','RESERVE') and
    ((dataset='ORDER' and farm_code||':order'=any((select prod_private.prod_read_scope_keys('orders',array['order']))::text[]))
    or (dataset='RESERVE' and farm_code||':reserve'=any((select prod_private.prod_read_scope_keys('orders',array['reserve']))::text[])))
    and prod_private.prod_order_rep_visible((select prod_private.prod_sales_rep_read_keys()),sales_rep_code,sales_rep));

insert into prod_private.archive_lines(
    dataset,source_file_name,report_date,farm_code,last_seen_date,itemcode,
    commonname,contsize,locationcode,lotcode,photos,photo_url,
    photo_date,spec,caliper,pick_note,av_note,sales_note,
    archived_at,updated_at,search_text,sales_rep_profile_id,sales_rep,sales_rep_code,
    customer_name,customer_id,consignee_name,consignee_id,order_number,unit_price,
    ledger_list_price,unit_list_price,line_dollar_value,order_status,source_unique_id,issue_photos,
    invoice_number,order_date,tripnumber,dock_num,drop_num,ship_date,
    hold_reason,shipped_qty,realized_price,freight,landed,drop_weight,
    checker,inspector,mistake,item_check_status,dock_status,issue_status,
    issue_note,line_key,folder_key,quantity,planstart,published)
select 'ORDER',source_file_name,report_date::text,farm_code,last_seen_date,itemcode,
    commonname,contsize,locationcode,lotcode,photos,photo_url,
    photo_date,spec,caliper,pick_note,av_note,sales_note,
    archived_at,updated_at,search_text,sales_rep_profile_id,sales_rep,sales_rep_code,
    customer_name,customer_id,consignee_name,consignee_id,order_number,unit_price,
    ledger_list_price,unit_list_price,line_dollar_value,order_status,source_unique_id,issue_photos,
    invoice_number,order_date,tripnumber,dock_num,drop_num,ship_date,
    hold_reason,shipped_qty,realized_price,freight,landed,drop_weight,
    checker,inspector,mistake,item_check_status,dock_status,issue_status,
    issue_note,order_line_key,order_folder_key,qty_ordered,planstart,row_content_hash is not null
from public.ph_orders_history;

insert into prod_private.archive_lines(
    dataset,source_file_name,report_date,farm_code,last_seen_date,itemcode,
    commonname,contsize,locationcode,lotcode,photos,photo_url,
    photo_date,spec,caliper,pick_note,av_note,sales_note,
    archived_at,updated_at,search_text,sales_rep_profile_id,sales_rep,sales_rep_code,
    customer_name,customer_id,consignee_name,consignee_id,order_number,unit_price,
    ledger_list_price,unit_list_price,line_dollar_value,order_status,hold_stop_code,hold_stop_reason,
    on_hand,available_qty,open_stock,line_key,folder_key,quantity,
    open_qty,planstart,published)
select 'RESERVE',source_file_name,report_date::text,farm_code,last_seen_date,itemcode,
    commonname,contsize,locationcode,lotcode,photos,photo_url,
    photo_date,spec,caliper,pick_note,av_note,sales_note,
    archived_at,updated_at,search_text,sales_rep_profile_id,sales_rep,sales_rep_code,
    customer_name,customer_id,consignee_name,consignee_id,order_number,unit_price,
    ledger_list_price,unit_list_price,line_dollar_value,order_status,hold_stop_code,hold_stop_reason,
    on_hand,available_qty,open_stock,reserve_history_key,reserve_folder_key,qty_reserved,
    open_qty,plan_start::text,row_content_hash is not null
from public.ph_reserves_history;

insert into prod_private.archive_lines(
    dataset,source_file_name,report_date,farm_code,last_seen_date,itemcode,
    commonname,contsize,locationcode,lotcode,photos,photo_url,
    photo_date,spec,caliper,pick_note,av_note,sales_note,
    archived_at,updated_at,search_text,source_unique_id,season,loc_match_pct,
    loc_photo_match,archive_reason,hold_stop_code,hold_stop_reason,on_hand,line_key,
    quantity)
select 'DRIVE',source_file_name,report_date::text,farm_code,last_seen_date,itemcode,
    commonname,contsize,locationcode,lotcode,photos,photo_url,
    photo_date,spec,caliper,pick_note,av_note,sales_note,
    archived_at,updated_at,search_text,source_unique_id,season,loc_match_pct,
    loc_photo_match,archive_reason,hold_stop_code,hold_stop_reason,on_hand,history_key,
    ptravailable
from public.ph_drive_mode_history
where archive_reason is distinct from 'drive_file_snapshot'
    or photo_date is not null or photo_url is not null or photos<>'[]'
    or not exists(select from public.prod_ph_history_ingest_files f where f.drive_file_id=source_file_id
        and f.status='MOVED' and f.report_type='DRIVE_AROUND')
    or spec is not null or caliper is not null or loc_match_pct is not null or loc_photo_match is not null
    or av_note is not null or pick_note is not null or sales_note is not null;

create index archive_lines_folder on prod_private.archive_lines(
    dataset,folder_key,customer_name,archived_at desc,line_key) where folder_key is not null;
create index archive_lines_rep on prod_private.archive_lines(dataset,sales_rep_profile_id)
    where sales_rep_profile_id is not null;
create index archive_lines_revision on prod_private.archive_lines(dataset,updated_at desc);
create index archive_lines_recent on prod_private.archive_lines(dataset,archived_at desc,line_key);
create index archive_lines_photo on prod_private.archive_lines(source_unique_id) where dataset='DRIVE';
create index archive_lines_trip on prod_private.archive_lines(tripnumber) where dataset='ORDER';
create index archive_lines_dock on prod_private.archive_lines(dock_num) where dataset='ORDER';
create index archive_lines_source on prod_private.archive_lines(source_unique_id) where dataset='ORDER';
analyze prod_private.archive_lines;

-- Preserve the authorized master publication, duplicate rank and closure checks.
create or replace function prod_private.capture_history_order_v1(
    p_table name,p_run uuid,p_farm text,p_day date,p_file text,p_dataset text)
returns bigint language plpgsql set search_path='' as $$
declare changes bigint;
    file_label text:=case when p_dataset='ORDER' then 'SOC_' else 'RESERVES_' end||p_day::text;
begin
    with rows as materialized (
        select s.line_key, r.*
        from prod_private.history_order_states_v1(p_table,p_run) s
        cross join lateral jsonb_to_record(s.row_values) r(order_number text,invoice_number text,
            customer_id text,customer_name text,consignee_id text,consignee_name text,
            sales_rep_code text,sales_rep text,itemcode text,commonname text,contsize text,
            lotcode text,locationcode text,ordered_qty numeric,shipped_qty numeric,unit_price numeric,
            list_price numeric,realized_price numeric,freight numeric,landed numeric,drop_weight numeric,
            trip_number text,dock_number text,drop_number text,plan_start date,ship_date date,
            order_status text,hold_reason text)
    ), orders as materialized (
        select order_number,array_agg(line_key order by line_key) line_keys from rows group by order_number
    ), heads as (
        insert into prod_private.history_order_publication_head as h(dataset,farm_code,order_number,final_seen_date,line_keys,active)
        select p_dataset,p_farm,order_number,p_day,line_keys,true from orders
        on conflict (dataset,farm_code,order_number) do update
            set final_seen_date=excluded.final_seen_date,line_keys=excluded.line_keys,active=true
            where (h.final_seen_date,h.line_keys,h.active) is distinct from (excluded.final_seen_date,excluded.line_keys,true)
    ), closed as (
        update prod_private.history_order_publication_head h set active=false
        where h.dataset=p_dataset and h.farm_code=p_farm and h.active
            and not exists(select from orders o where o.order_number=h.order_number)
    )
    insert into prod_private.archive_lines as a(
        dataset,line_key,farm_code,last_seen_date,source_file_name,report_date,published,
        order_number,invoice_number,customer_id,customer_name,consignee_id,consignee_name,
        sales_rep_code,sales_rep,itemcode,commonname,contsize,lotcode,locationcode,quantity,shipped_qty,
        unit_price,unit_list_price,ledger_list_price,realized_price,freight,landed,drop_weight,
        tripnumber,dock_num,drop_num,planstart,ship_date,order_status,hold_reason,folder_key,open_qty,search_text)
    select p_dataset,line_key,p_farm,p_day,file_label,p_day::text,true,
        order_number,invoice_number,customer_id,coalesce(customer_name,''),consignee_id,consignee_name,
        sales_rep_code,sales_rep,coalesce(itemcode,''),commonname,contsize,lotcode,locationcode,ordered_qty,shipped_qty,
        unit_price,coalesce(list_price,0),list_price,realized_price,freight,landed,drop_weight,
        trip_number,dock_number,drop_number,plan_start::text,ship_date,order_status,hold_reason,order_number,
        case when ordered_qty is not null then greatest(ordered_qty-coalesce(shipped_qty,0),0) end,
        lower(concat_ws(' ',file_label,sales_rep,customer_name,consignee_name,order_number,
            trip_number,dock_number,itemcode,commonname,locationcode,lotcode))
    from rows
    on conflict(dataset,line_key) do update set last_seen_date=excluded.last_seen_date
        where a.last_seen_date<excluded.last_seen_date;
    get diagnostics changes=row_count;
    return changes;
end $$;

CREATE OR REPLACE FUNCTION prod_private.capture_history_drive_v1(p_table name, p_run uuid, p_farm text, p_day date, p_file text)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare changes bigint;
begin
  execute format($sql$
    with fields as (
      select row_id,
        upper(nullif(btrim(payload->>'itemcode'),'')) itemcode,nullif(btrim(payload->>'commonname'),'') commonname,
        upper(nullif(btrim(payload->>'contsize'),'')) contsize,upper(nullif(btrim(payload->>'lotcode'),'')) lotcode,
        upper(nullif(btrim(payload->>'locationcode'),'')) locationcode,
        upper(nullif(btrim(payload->>'blockalpha'),'')) block_alpha,nullif(btrim(payload->>'blocknumber'),'') block_number,
        prod_private.history_decimal_v1(payload->>'ptronhand') on_hand,
        prod_private.history_decimal_v1(payload->>'ptrreviewed') review,
        prod_private.history_decimal_v1(payload->>'ptravailable') available,
        prod_private.history_decimal_v1(payload->>'open_stock') open_stock,
        upper(nullif(btrim(payload->>'holdstopcode'),'')) hold_code,nullif(btrim(payload->>'holdstopreason'),'') hold_reason,
        upper(nullif(btrim(payload->>'priority'),'')) pri,nullif(btrim(payload->>'itemspec'),'') spec
      from public.%I where import_id=$1
    ), ranked as (
      select f.*,md5(jsonb_build_array(itemcode,contsize,lotcode,locationcode)::text) signature,
        md5((to_jsonb(f)-'row_id')::text) hash,
        row_number() over (partition by itemcode,contsize,lotcode,locationcode
          order by md5((to_jsonb(f)-'row_id')::text),row_id)::integer rank
      from fields f
    )
    insert into prod_private.archive_lines as a(
        dataset,line_key,source_file_name,report_date,archive_reason,farm_code,last_seen_date,
        itemcode,commonname,contsize,lotcode,locationcode,on_hand,quantity,open_stock,
        hold_stop_code,hold_stop_reason,spec,search_text)
    select 'DRIVE','ledger-v1:'||md5(jsonb_build_array($2,signature,rank,hash)::text),
        'DRIVE_'||to_char($3,'YYYY-MM-DD'),$3::text,'erp_sync_ledger_v1',$2,$3,
        itemcode,commonname,contsize,lotcode,locationcode,on_hand,available,open_stock,
        hold_code,hold_reason,spec,lower(concat_ws(' ','DRIVE_'||$3::text,itemcode,commonname,contsize,locationcode,lotcode))
    from ranked
    on conflict(dataset,line_key) do update set last_seen_date=excluded.last_seen_date
        where a.last_seen_date<excluded.last_seen_date
  $sql$,p_table) using p_run,p_farm,p_day;
  get diagnostics changes=row_count;
  return changes;
end
$function$;

alter policy history_publication_head_read on prod_private.history_order_publication_head
using (farm_code||':'||lower(dataset)=any((select prod_private.prod_read_scope_keys(
    'orders',array['order','reserve']))::text[])
    and exists(select from prod_private.archive_lines a
        where a.dataset=history_order_publication_head.dataset and a.published
        and a.farm_code=history_order_publication_head.farm_code
        and a.line_key=any(history_order_publication_head.line_keys)));

create or replace view public.v_ph_reserves_longitudinal_history with (security_invoker=true) as
 WITH active AS (
         SELECT prod_gnc_10_ph_soc_reserves.row_id,
            prod_gnc_10_ph_soc_reserves.farm_code,
            prod_gnc_10_ph_soc_reserves.payload
           FROM prod_gnc_10_ph_soc_reserves
        UNION ALL
         SELECT prod_gnc_20_tx_soc_reserves.row_id,
            prod_gnc_20_tx_soc_reserves.farm_code,
            prod_gnc_20_tx_soc_reserves.payload
           FROM prod_gnc_20_tx_soc_reserves
        UNION ALL
         SELECT prod_gnc_40_nc_soc_reserves.row_id,
            prod_gnc_40_nc_soc_reserves.farm_code,
            prod_gnc_40_nc_soc_reserves.payload
           FROM prod_gnc_40_nc_soc_reserves
        )
 SELECT a.farm_code,
    a.row_id AS line_key,
    r.order_number,
    r.customer_id,
    r.customer_name,
    r.consignee_id,
    r.consignee_name,
    r.sales_rep_code,
    r.sales_rep,
    r.itemcode,
    r.commonname,
    r.contsize,
    r.lotcode,
    r.locationcode,
    r.ordered_qty AS reserved_qty,
        CASE
            WHEN (r.ordered_qty IS NOT NULL) THEN GREATEST((r.ordered_qty - COALESCE(r.shipped_qty, (0)::numeric)), (0)::numeric)
            ELSE NULL::numeric
        END AS open_qty,
    r.unit_price,
    r.list_price,
    r.plan_start,
    r.order_status,
    true AS is_live,
    NULL::date AS final_seen_date
   FROM (active a
     CROSS JOIN LATERAL prod_private.history_order_row_v1(a.payload) r(order_number, invoice_number, customer_id, customer_name, consignee_id, consignee_name, sales_rep_code, sales_rep, itemcode, commonname, contsize, lotcode, locationcode, ordered_qty, shipped_qty, unit_price, list_price, realized_price, freight, landed, drop_weight, trip_number, dock_number, drop_number, plan_start, ship_date, order_status, hold_reason))
UNION ALL
 SELECT h.farm_code,
    h.line_key AS line_key,
    h.order_number,
    h.customer_id,
    h.customer_name,
    h.consignee_id,
    h.consignee_name,
    h.sales_rep_code,
    h.sales_rep,
    h.itemcode,
    h.commonname,
    h.contsize,
    h.lotcode,
    h.locationcode,
    h.quantity AS reserved_qty,
    h.open_qty,
    h.unit_price,
    h.ledger_list_price AS list_price,
    h.planstart::date as plan_start,
    h.order_status,
    false AS is_live,
    p.final_seen_date
   FROM (prod_private.history_order_publication_head p
     JOIN prod_private.archive_lines h ON h.published AND h.dataset=p.dataset AND (((h.line_key = ANY (p.line_keys)) AND (h.last_seen_date = p.final_seen_date) AND (h.farm_code = p.farm_code) AND (h.order_number = p.order_number))))
  WHERE ((p.dataset = 'RESERVE'::text) AND (NOT p.active));

create or replace view public.v_ph_soc_customer_pricing_history with (security_invoker=true) as
 WITH active AS (
         SELECT prod_gnc_10_ph_soc_open_orders.row_id,
            prod_gnc_10_ph_soc_open_orders.farm_code,
            prod_gnc_10_ph_soc_open_orders.payload
           FROM prod_gnc_10_ph_soc_open_orders
        UNION ALL
         SELECT prod_gnc_20_tx_soc_open_orders.row_id,
            prod_gnc_20_tx_soc_open_orders.farm_code,
            prod_gnc_20_tx_soc_open_orders.payload
           FROM prod_gnc_20_tx_soc_open_orders
        UNION ALL
         SELECT prod_gnc_40_nc_soc_open_orders.row_id,
            prod_gnc_40_nc_soc_open_orders.farm_code,
            prod_gnc_40_nc_soc_open_orders.payload
           FROM prod_gnc_40_nc_soc_open_orders
        )
 SELECT a.farm_code,
    a.row_id AS line_key,
    r.order_number,
    r.invoice_number,
    r.customer_id,
    r.customer_name,
    r.consignee_id,
    r.consignee_name,
    r.sales_rep_code,
    r.sales_rep,
    r.itemcode,
    r.commonname,
    r.contsize,
    r.lotcode,
    r.locationcode,
    r.ordered_qty,
    r.shipped_qty,
    r.unit_price,
    r.list_price,
    r.realized_price,
    r.freight,
    r.landed,
    r.drop_weight,
    r.trip_number,
    r.dock_number,
    r.drop_number,
    r.plan_start,
    r.ship_date,
    r.order_status,
    r.hold_reason,
    true AS is_live,
    NULL::date AS final_seen_date
   FROM (active a
     CROSS JOIN LATERAL prod_private.history_order_row_v1(a.payload) r(order_number, invoice_number, customer_id, customer_name, consignee_id, consignee_name, sales_rep_code, sales_rep, itemcode, commonname, contsize, lotcode, locationcode, ordered_qty, shipped_qty, unit_price, list_price, realized_price, freight, landed, drop_weight, trip_number, dock_number, drop_number, plan_start, ship_date, order_status, hold_reason))
UNION ALL
 SELECT h.farm_code,
    h.line_key AS line_key,
    h.order_number,
    h.invoice_number,
    h.customer_id,
    h.customer_name,
    h.consignee_id,
    h.consignee_name,
    h.sales_rep_code,
    h.sales_rep,
    h.itemcode,
    h.commonname,
    h.contsize,
    h.lotcode,
    h.locationcode,
    h.quantity AS ordered_qty,
    h.shipped_qty,
    h.unit_price,
    h.ledger_list_price AS list_price,
    h.realized_price,
    h.freight,
    h.landed,
    h.drop_weight,
    h.tripnumber AS trip_number,
    h.dock_num AS dock_number,
    h.drop_num AS drop_number,
    (h.planstart)::date AS plan_start,
    h.ship_date,
    h.order_status,
    h.hold_reason,
    false AS is_live,
    p.final_seen_date
   FROM (prod_private.history_order_publication_head p
     JOIN prod_private.archive_lines h ON h.published AND h.dataset=p.dataset AND (((h.line_key = ANY (p.line_keys)) AND (h.last_seen_date = p.final_seen_date) AND (h.farm_code = p.farm_code) AND (h.order_number = p.order_number))))
  WHERE ((p.dataset = 'ORDER'::text) AND (NOT p.active));
