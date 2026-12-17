-- Step 4C. Install the three scripts in order in one transaction.
set local lock_timeout='5s';
set local statement_timeout='120s';
set local search_path=public,extensions;
create function private.archive_folders_31206(kind text, path jsonb, pg int, lim int, actor_id uuid, global_scope boolean)
returns jsonb language sql stable set search_path='' as $$
    with grouped as (
        select (case when kind='orders' then
            array[coalesce(nullif(customer_name,''),'Unassigned'),coalesce(nullif(consignee_name,''),'Unassigned'),folder_key]
        else array[coalesce(nullif(sales_rep,''),'Unassigned'),coalesce(nullif(customer_name,''),'Unassigned'),
            coalesce(nullif(consignee_name,''),'Unassigned'),folder_key] end)[jsonb_array_length(path)+1] as value,
            count(*) records,coalesce(sum(line_dollar_value),0) amount,
            case when jsonb_array_length(path)=case kind when 'orders' then 2 else 3 end then max(report_date) end as stamp
        from prod_private.archive_lines
        where dataset=case kind when 'orders' then 'ORDER' else 'RESERVE' end
            and (global_scope or sales_rep_profile_id=actor_id)
            and (kind='orders' or path->>0 is null or coalesce(nullif(sales_rep,''),'Unassigned')=path->>0)
            and (path->>(case kind when 'orders' then 0 else 1 end) is null
                or customer_name=path->>(case kind when 'orders' then 0 else 1 end))
            and (path->>(case kind when 'orders' then 1 else 2 end) is null
                or coalesce(nullif(consignee_name,''),'Unassigned')=path->>(case kind when 'orders' then 1 else 2 end))
        group by 1
    ), paged as (
        select * from grouped order by stamp desc nulls last,lower(value) offset pg*lim limit lim
    )
    select jsonb_build_object('total',(select count(*) from grouped),'rows',
        coalesce(jsonb_agg(jsonb_build_object('kind','folder','key',
            md5(concat_ws(':',kind,jsonb_array_length(path),path->>0,path->>1,path->>2,value)),
            'value',value,'label',value,'subtitle',case
                when jsonb_array_length(path)=case kind when 'orders' then 2 else 3 end then coalesce(stamp,'Date unavailable')
                when jsonb_array_length(path)>0 then path->>-1
                when kind='orders' then 'Customer' else 'Sales Rep' end,
            'recordCount',records,'totalValue',case when global_scope then amount end)
            order by stamp desc nulls last,lower(value)),'[]'::jsonb))
    from paged
$$;
revoke all on function private.archive_folders_31206(text,jsonb,int,int,uuid,boolean) from public,anon,authenticated,service_role;

create function private.archive_records_31206(record_kind text,path jsonb,page_value int,page_size_value int,
    actor_id uuid,global_scope boolean) returns jsonb language plpgsql stable set search_path='' as $$
declare
    path_0 text:=path->>0;
    path_1 text:=path->>1;
    path_2 text:=path->>2;
    path_3 text:=path->>3;
    row_total bigint;
    rows_value jsonb;
begin
    if record_kind='orders' then
      select count(*) into row_total from prod_private.archive_lines where dataset='ORDER' and customer_name=path_0
        and coalesce(nullif(consignee_name,''),'Unassigned')=path_1 and folder_key=path_2
        and (global_scope or sales_rep_profile_id=actor_id);
      select coalesce(jsonb_agg(record order by occurred_at desc nulls last,id),'[]'::jsonb) into rows_value from (
        select archived_at occurred_at,line_key id,jsonb_build_object('kind','record','id',line_key,
          'title',coalesce(nullif(commonname,''),itemcode),'subtitle',folder_key,'status',coalesce(issue_status,dock_status,'Archived'),
          'occurredAt',coalesce(order_date,archived_at),'itemcode',itemcode,'commonname',coalesce(commonname,''),'contsize',coalesce(contsize,''),
          'locationcode',coalesce(locationcode,''),'lotcode',coalesce(lotcode,''),'quantity',quantity,
          'unitListPrice',case when global_scope then unit_list_price else null end,
          'lineDollarValue',case when global_scope then line_dollar_value else null end,'photoLinks',private.archive_photo_array_v2366(photos,array[photo_url]),
          'facts',jsonb_build_object('Order',order_number,'Trip #',tripnumber,'Dock',dock_num,'Drop',drop_num,'PlanStart',planstart,
            'Checker',checker,'Inspector',inspector,'Mistake',mistake,'Item Check',item_check_status,'Issue',issue_status,
            'Spec',spec,'Caliper',caliper),'notes',to_jsonb(array_remove(array[issue_note,pick_note,av_note,sales_note],null))) record
        from prod_private.archive_lines where dataset='ORDER' and customer_name=path_0 and coalesce(nullif(consignee_name,''),'Unassigned')=path_1
          and folder_key=path_2 and (global_scope or sales_rep_profile_id=actor_id)
        order by archived_at desc,line_key offset page_value*page_size_value limit page_size_value) records;
    elsif record_kind='reserves' then
      select count(*) into row_total from prod_private.archive_lines where dataset='RESERVE' and coalesce(nullif(sales_rep,''),'Unassigned')=path_0
        and customer_name=path_1 and coalesce(nullif(consignee_name,''),'Unassigned')=path_2 and folder_key=path_3
        and (global_scope or sales_rep_profile_id=actor_id);
      select coalesce(jsonb_agg(record order by occurred_at desc nulls last,id),'[]'::jsonb) into rows_value from (
        select archived_at occurred_at,line_key id,jsonb_build_object('kind','record','id',line_key,
          'title',coalesce(nullif(commonname,''),itemcode),'subtitle',folder_key,
          'status',case when nullif(hold_stop_code,'') is null then 'Reserved' else 'Hold '||hold_stop_code end,
          'occurredAt',archived_at,'itemcode',itemcode,'commonname',coalesce(commonname,''),'contsize',coalesce(contsize,''),
          'locationcode',coalesce(locationcode,''),'lotcode',coalesce(lotcode,''),'quantity',quantity,
          'unitListPrice',case when global_scope then unit_list_price else null end,
          'lineDollarValue',case when global_scope then line_dollar_value else null end,'photoLinks',private.archive_photo_array_v2366(photos,array[photo_url]),
          'facts',jsonb_build_object('Sales Rep',sales_rep,'Customer',customer_name,'Consignee',consignee_name,'Order',order_number,
            'On Hand',on_hand,'Available',available_qty,'Open Stock',open_stock,'Hold',hold_stop_code,'Hold Reason',hold_stop_reason,
            'Spec',spec,'Caliper',caliper),'notes',to_jsonb(array_remove(array[pick_note,av_note,sales_note],null))) record
        from prod_private.archive_lines where dataset='RESERVE' and coalesce(nullif(sales_rep,''),'Unassigned')=path_0 and customer_name=path_1
          and coalesce(nullif(consignee_name,''),'Unassigned')=path_2 and folder_key=path_3
          and (global_scope or sales_rep_profile_id=actor_id)
        order by archived_at desc,line_key offset page_value*page_size_value limit page_size_value) records;
    end if;
    return jsonb_build_object('total',row_total,'rows',rows_value);
end $$;
revoke all on function private.archive_records_31206(text,jsonb,int,int,uuid,boolean) from public,anon,authenticated,service_role;

create function private.archive_search_requests_31206(search_value text,page_size_value int,actor_id uuid,global_scope boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare rows_value jsonb;
begin
      select coalesce(jsonb_agg(record order by occurred_at desc nulls last,id),'[]'::jsonb) into rows_value from (
        select coalesce(history.date_completed,history.requested_at,history.created_at) occurred_at,history.unique_id id,
          jsonb_build_object('kind','record','id',history.unique_id,'title',coalesce(nullif(history.commonname,''),history.itemcode),
            'subtitle',concat_ws(' • ',coalesce(nullif(history.customer_name,''),nullif(history.customername,''),'Unassigned'),
              coalesce(nullif(history.consignee_name,''),nullif(history.consigneename,''),'Unassigned'),history.request_folder),
            'status',coalesce(nullif(history.status,''),nullif(history.req_status,''),'Completed'),
            'occurredAt',coalesce(history.date_completed,history.requested_at,history.created_at),'itemcode',coalesce(history.itemcode,''),
            'commonname',coalesce(history.commonname,''),'contsize',coalesce(history.contsize,''),'locationcode',coalesce(history.locationcode,''),
            'lotcode',coalesce(history.lotcode,''),'quantity',coalesce(history.request_qty,history.effective_qty),
            'unitListPrice',case when global_scope then coalesce(history.unit_list_price,history.listprice) else null end,
            'lineDollarValue',case when global_scope then history.line_dollar_value else null end,
            'photoLinks',private.archive_photo_array_v2366(history.photos,array[history.photo_url,history.req_photo_link,history.photo_link]),
            'facts',jsonb_build_object('Sales Rep',coalesce(history.sales_rep,history.requested_by),'Customer',coalesce(history.customer_name,history.customername),
              'Consignee',coalesce(history.consignee_name,history.consigneename),'Folder',history.request_folder,'Spec',coalesce(history.spec,history.req_spec,history.request_spec),
              'Caliper',coalesce(history.caliper,history.req_caliper,history.request_caliper),'Loc Match %',history.loc_match_pct,
              'Loc Photo Match',history.loc_photo_match),'notes',to_jsonb(array_remove(array[history.pick_note,history.av_note,history.sales_note,history.comments],null))) record
        from public.ph_requests_completed_history history
        where (global_scope or history.assigned_rep_id=actor_id)
          and lower(coalesce(history.itemcode,'')||' '||coalesce(history.commonname,'')||' '||coalesce(history.locationcode,'')||' '||
            coalesce(history.customer_name,history.customername,'')||' '||coalesce(history.consignee_name,history.consigneename,'')||' '||
            coalesce(history.request_folder,'')) like '%'||search_value||'%'
        order by coalesce(history.date_completed,history.requested_at,history.created_at) desc nulls last,history.unique_id
        limit page_size_value) records;
    return jsonb_build_object('total',jsonb_array_length(rows_value),'rows',rows_value);
end $$;
revoke all on function private.archive_search_requests_31206(text,int,uuid,boolean) from public,anon,authenticated,service_role;

create function private.archive_search_orders_31206(search_value text,page_size_value int,actor_id uuid,global_scope boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare rows_value jsonb;
begin
      select coalesce(jsonb_agg(record order by occurred_at desc nulls last,id),'[]'::jsonb) into rows_value from (
        select history.archived_at occurred_at,history.line_key id,jsonb_build_object('kind','record','id',history.line_key,
          'title',coalesce(nullif(history.commonname,''),history.itemcode),'subtitle',history.folder_key,
          'status',coalesce(history.issue_status,history.dock_status,'Archived'),'occurredAt',coalesce(history.order_date,history.archived_at),
          'itemcode',history.itemcode,'commonname',coalesce(history.commonname,''),'contsize',coalesce(history.contsize,''),
          'locationcode',coalesce(history.locationcode,''),'lotcode',coalesce(history.lotcode,''),'quantity',history.quantity,
          'unitListPrice',case when global_scope then history.unit_list_price else null end,
          'lineDollarValue',case when global_scope then history.line_dollar_value else null end,
          'photoLinks',private.archive_photo_array_v2366(history.photos,array[history.photo_url]),
          'facts',jsonb_build_object('Customer',history.customer_name,'Consignee',history.consignee_name,'Trip #',history.tripnumber,
            'Dock',history.dock_num,'Drop',history.drop_num,'PlanStart',history.planstart,'Checker',history.checker,
            'Inspector',history.inspector,'Mistake',history.mistake),'notes',to_jsonb(array_remove(array[history.issue_note,history.pick_note,history.av_note,history.sales_note],null))) record
        from prod_private.archive_lines history where history.dataset='ORDER' and history.search_text like '%'||search_value||'%'
          and (global_scope or history.sales_rep_profile_id=actor_id)
        order by history.archived_at desc,history.line_key limit page_size_value) records;
    return jsonb_build_object('total',jsonb_array_length(rows_value),'rows',rows_value);
end $$;
revoke all on function private.archive_search_orders_31206(text,int,uuid,boolean) from public,anon,authenticated,service_role;

create function private.archive_search_reserves_31206(search_value text,page_size_value int,actor_id uuid,global_scope boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare rows_value jsonb;
begin
      select coalesce(jsonb_agg(record order by occurred_at desc nulls last,id),'[]'::jsonb) into rows_value from (
        select history.archived_at occurred_at,history.line_key id,jsonb_build_object('kind','record','id',history.line_key,
          'title',coalesce(nullif(history.commonname,''),history.itemcode),'subtitle',history.folder_key,'status','Reserved',
          'occurredAt',history.archived_at,'itemcode',history.itemcode,'commonname',coalesce(history.commonname,''),
          'contsize',coalesce(history.contsize,''),'locationcode',coalesce(history.locationcode,''),'lotcode',coalesce(history.lotcode,''),
          'quantity',history.quantity,'unitListPrice',case when global_scope then history.unit_list_price else null end,
          'lineDollarValue',case when global_scope then history.line_dollar_value else null end,
          'photoLinks',private.archive_photo_array_v2366(history.photos,array[history.photo_url]),
          'facts',jsonb_build_object('Sales Rep',history.sales_rep,'Customer',history.customer_name,'Consignee',history.consignee_name,
            'Order',history.order_number,'On Hand',history.on_hand,'Available',history.available_qty,'Open Stock',history.open_stock,
            'Hold',history.hold_stop_code),'notes',to_jsonb(array_remove(array[history.hold_stop_reason,history.pick_note,history.av_note,history.sales_note],null))) record
        from prod_private.archive_lines history where history.dataset='RESERVE' and history.search_text like '%'||search_value||'%'
          and (global_scope or history.sales_rep_profile_id=actor_id)
        order by history.archived_at desc,history.line_key limit page_size_value) records;
    return jsonb_build_object('total',jsonb_array_length(rows_value),'rows',rows_value);
end $$;
revoke all on function private.archive_search_reserves_31206(text,int,uuid,boolean) from public,anon,authenticated,service_role;

create function private.archive_search_drive_31206(search_value text,page_size_value int,actor_id uuid,global_scope boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare rows_value jsonb;
begin
      with dimensions as materialized (
        select distinct dimension.itemcode from public.ph_historical_inventory_dimensions dimension
        where dimension.commonname_key like '%'||search_value||'%' or lower(dimension.itemcode) like search_value||'%'
        order by dimension.itemcode limit 20),report_matches as (
        select row.report_date::timestamptz occurred_at,row.unique_id id,jsonb_build_object('kind','record','id',row.unique_id,
          'title',coalesce(nullif(row.commonname,''),row.itemcode),'subtitle',row.file_name,'status',coalesce(nullif(row.holdstopcode,''),'Archived'),
          'occurredAt',row.report_date,'itemcode',coalesce(row.itemcode,''),'commonname',coalesce(row.commonname,''),
          'contsize',coalesce(row.contsize,''),'locationcode',coalesce(row.locationcode,''),'lotcode',coalesce(row.lotcode,''),
          'quantity',row.ptravailable,'unitListPrice',null,'lineDollarValue',null,'photoLinks','[]'::jsonb,
          'facts',jsonb_build_object('File',row.file_name,'Report Date',row.report_date,'Season',row.season,'Available',row.ptravailable,
            'On Hand',row.ptronhand,'Hold',row.holdstopcode,'Hold Reason',row.holdstopreason),'notes',to_jsonb(array_remove(array[row.locationnote,row.salesnote],null))) record
        from dimensions dimension cross join lateral (
            select source.*,source.file_date::date report_date,source.drive_file_id||':'||source.row_key unique_id
            from public.prod_ph_drive_around_history source
            where source.itemcode=dimension.itemcode and source.change_type<>'REMOVED'
            order by source.file_date desc,source.file_seq desc,source.id desc limit 5) row),
      evidence_matches as (
        select history.archived_at occurred_at,history.line_key id,jsonb_build_object('kind','record','id',history.line_key,
          'title',coalesce(nullif(history.commonname,''),history.itemcode,'Historical Evidence'),'subtitle',coalesce(history.source_file_name,history.archive_reason),
          'status',history.archive_reason,'occurredAt',history.archived_at,'itemcode',coalesce(history.itemcode,''),
          'commonname',coalesce(history.commonname,''),'contsize',coalesce(history.contsize,''),'locationcode',coalesce(history.locationcode,''),
          'lotcode',coalesce(history.lotcode,''),'quantity',coalesce(history.quantity,history.on_hand),'unitListPrice',null,'lineDollarValue',null,
          'photoLinks',private.archive_photo_array_v2366(history.photos,array[history.photo_url]),
          'facts',jsonb_build_object('Report Date',history.report_date,'Season',history.season,'Spec',history.spec,'Caliper',history.caliper,
            'Loc Match %',history.loc_match_pct,'Loc Photo Match',history.loc_photo_match,'Hold',history.hold_stop_code),
          'notes',to_jsonb(array_remove(array[history.pick_note,history.av_note,history.sales_note,history.hold_stop_reason],null))) record
        from prod_private.archive_lines history where history.dataset='DRIVE' and history.search_text like '%'||search_value||'%'
        order by history.archived_at desc limit page_size_value)
      select coalesce(jsonb_agg(record order by occurred_at desc nulls last,id),'[]'::jsonb) into rows_value
      from (select * from report_matches union all select * from evidence_matches order by occurred_at desc nulls last limit page_size_value) matches;
    return jsonb_build_object('total',jsonb_array_length(rows_value),'rows',rows_value);
end $$;
revoke all on function private.archive_search_drive_31206(text,int,uuid,boolean) from public,anon,authenticated,service_role;

create function private.validate_archive_query_31206(p_query jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare
    operation text:=p_query->>'operation';
    record_kind text:=p_query->>'recordKind';
begin
  if jsonb_typeof(coalesce(p_query,'{}'::jsonb))<>'object'
    or exists(select 1 from jsonb_object_keys(coalesce(p_query,'{}'::jsonb)) key
      where key not in ('operation','recordKind','path','query','page','pageSize','view')) then
    raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
  end if;
  if p_query ? 'view' and (jsonb_typeof(p_query->'view')<>'string'
    or p_query->>'view' not in ('historical-requests','request-history')) then
    raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
  end if;
  if operation is null or operation not in ('archive-folders','archive-records','archive-search')
    or record_kind is null or record_kind not in ('requests','orders','reserves','drive') then
    raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
  end if;
  if operation<>'archive-search' and record_kind='requests' then
    raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
  end if;
  if p_query ? 'path' then
    if jsonb_typeof(p_query->'path')<>'array' or jsonb_array_length(p_query->'path')>5
      or exists(select 1 from jsonb_array_elements(p_query->'path') entry
        where jsonb_typeof(entry)<>'string' or length(entry#>>'{}') not between 1 and 500) then
      raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
    end if;
  end if;
  if operation='archive-search' then
    if jsonb_typeof(p_query->'query') is distinct from 'string' or length(btrim(p_query->>'query')) not between 2 and 100 then
      raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
    end if;
  elsif p_query ? 'query' then
    raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
  end if;
  if p_query ? 'page' then
    if jsonb_typeof(p_query->'page')<>'number' or coalesce(p_query->>'page','') !~ '^(0|[1-9][0-9]{0,4})$' then
      raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
    end if;
  end if;
  if p_query ? 'pageSize' then
    if jsonb_typeof(p_query->'pageSize')<>'number' or coalesce(p_query->>'pageSize','') !~ '^[1-9][0-9]?$|^100$' then
      raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
    end if;
  end if;
end $$;
revoke all on function private.validate_archive_query_31206(jsonb) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.historical_archive_read_v1(p_query jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '2s'
AS $function$
declare
    actor_id uuid:=auth.uid();
    global_scope boolean;
    operation text:=p_query->>'operation';
    record_kind text:=p_query->>'recordKind';
    path_value jsonb:=coalesce(p_query->'path','[]');
    path_length int;
    max_depth int;
    search_value text:=lower(btrim(p_query->>'query'));
    page_value int;
    page_size_value int;
    revision_value text;
    result jsonb;
begin
    if actor_id is null then raise exception using errcode='42501',message='HISTORICAL_ARCHIVE_AUTH_REQUIRED'; end if;
    perform sales_private.actor(actor_id);
    perform private.validate_archive_query_31206(p_query);
    if private.navigation_module_allowed_v1(actor_id,coalesce(p_query->>'view','historical-requests')) is not true then
        raise exception using errcode='42501',message='HISTORICAL_ARCHIVE_FORBIDDEN';
    end if;
    if record_kind='drive' and operation<>'archive-search' then
        return public.historical_archive_read_v2(p_query);
    end if;
    path_length:=jsonb_array_length(path_value);
    page_value:=coalesce((p_query->>'page')::int,0);
    page_size_value:=coalesce((p_query->>'pageSize')::int,25);
  global_scope:=private.history_dylan_financial_v1(actor_id);
  max_depth:=case record_kind when 'orders' then 3 when 'reserves' then 4 when 'drive' then 3 else 0 end;
    if operation='archive-folders' then
        if path_length>=max_depth then raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_PATH_INVALID'; end if;
        result:=private.archive_folders_31206(record_kind,path_value,page_value,page_size_value,actor_id,global_scope);
    elsif operation='archive-records' then
        if path_length<>max_depth then raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_PATH_INVALID'; end if;
        result:=private.archive_records_31206(record_kind,path_value,page_value,page_size_value,actor_id,global_scope);
    else
        result:=case record_kind
            when 'requests' then private.archive_search_requests_31206(search_value,page_size_value,actor_id,global_scope)
            when 'orders' then private.archive_search_orders_31206(search_value,page_size_value,actor_id,global_scope)
            when 'reserves' then private.archive_search_reserves_31206(search_value,page_size_value,actor_id,global_scope)
            when 'drive' then private.archive_search_drive_31206(search_value,page_size_value,actor_id,global_scope)
        end;
    end if;
  revision_value:=case record_kind
    when 'requests' then 'requests:'||coalesce((select extract(epoch from max(updated_at))::bigint::text from public.ph_requests_completed_history),'0')
    else record_kind||':'||coalesce((select extract(epoch from max(updated_at))::bigint::text
        from prod_private.archive_lines where dataset=case record_kind when 'drive' then 'DRIVE'
            when 'orders' then 'ORDER' else 'RESERVE' end),'0') end;
  return jsonb_build_object('scope',case when global_scope then 'all' else 'own' end,'financials',global_scope,
    'recordKind',record_kind,'operation',operation,'path',path_value,'depth',path_length,'maxDepth',max_depth,
    'revision',revision_value,'generatedAt',clock_timestamp(),'page',page_value,'pageSize',page_size_value)||result;
end
$function$;

CREATE OR REPLACE FUNCTION private.historical_photo_date_for_record_v2368(p_kind text, p_row jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  date_value text;
  taken_at timestamptz;
begin
  if coalesce(jsonb_typeof(p_row->'photoLinks'),'')<>'array' or jsonb_array_length(p_row->'photoLinks')=0 then return null; end if;
  if p_kind='requests' then
    select history.photo_date into date_value from public.ph_requests_completed_history history
    where history.unique_id=p_row->>'id' limit 1;
  elsif p_kind='orders' then
    select history.photo_date into date_value from prod_private.archive_lines history
    where history.dataset='ORDER' and history.line_key=p_row->>'id' limit 1;
  elsif p_kind='reserves' then
    select history.photo_date into date_value from prod_private.archive_lines history
    where history.dataset='RESERVE' and history.line_key=p_row->>'id' limit 1;
  elsif p_kind='drive' then
    select history.photo_date into date_value from prod_private.archive_lines history
    where history.dataset='DRIVE' and (history.source_unique_id=p_row->>'id' or history.line_key=p_row->>'id')
    order by history.updated_at desc nulls last limit 1;
    if nullif(btrim(coalesce(date_value,'')),'') is null then
      select max(asset.photo_at) into taken_at from public.ph_photo_history_assets asset
      where upper(btrim(asset.itemcode))=upper(btrim(p_row->>'itemcode'))
        and (nullif(btrim(p_row->>'locationcode'),'') is null or nullif(btrim(asset.locationcode),'') is null
          or upper(btrim(asset.locationcode))=upper(btrim(p_row->>'locationcode')));
    end if;
  end if;
  taken_at:=coalesce(public.safe_parse_timestamptz(date_value,null),taken_at);
  return case when taken_at is null then null else to_char(taken_at at time zone 'America/Chicago','MM/DD/YY') end;
end
$function$;
