begin;
set local lock_timeout='5s';

create function private.drive_read_page_31203(file_key text,month_key text,pg int,lim int)
returns jsonb language plpgsql stable set search_path='' as $$
declare
    receipt public.prod_ph_history_ingest_files;
    payload jsonb;
    total integer;
begin
    select * into receipt from public.prod_ph_history_ingest_files
    where drive_file_id=file_key and report_type='DRIVE_AROUND' and status='MOVED'
    and to_char(logical_date,'YYYY-MM')=month_key;
    if not found then
        return jsonb_build_object('rows','[]'::jsonb,'total',0);
    end if;
    if receipt.cold_archive is not null then
        payload:=jsonb_build_object('kind','record','id',file_key,'title',receipt.file_name,
            'subtitle',receipt.original_name,'status','Archived','occurredAt',receipt.logical_date,
            'itemcode','','commonname','','contsize','','locationcode','','lotcode','','quantity',null,
            'unitListPrice',null,'lineDollarValue',null,'photoLinks','[]'::jsonb,'notes','[]'::jsonb,
            'facts',jsonb_build_object('File',receipt.file_name,'Report Date',receipt.logical_date,
                'Rows',receipt.raw_row_count,'Archive',receipt.cold_archive->>'path',
                'SHA-256',receipt.cold_archive->>'sha256'));
        return jsonb_build_object('total',1,'rows',case when pg=0 then jsonb_build_array(payload) else '[]'::jsonb end);
    end if;
    total:=receipt.rows_initial+receipt.rows_changed+receipt.rows_removed;
    with page as materialized (
        select * from public.prod_ph_drive_around_history where drive_file_id=file_key
        order by row_key offset pg*lim limit lim
    )
    select jsonb_agg(jsonb_build_object(
        'kind','record','id',file_key||':'||h.row_key,'title',coalesce(nullif(h.commonname,''),h.itemcode),
        'subtitle',receipt.file_name,'status',case when change_type='REMOVED' then 'Removed'
            else coalesce(nullif(h.holdstopcode,''),'Archived') end,'occurredAt',receipt.logical_date,
        'itemcode',coalesce(h.itemcode,''),'commonname',coalesce(h.commonname,''),
        'contsize',coalesce(h.contsize,''),'locationcode',coalesce(h.locationcode,''),
        'lotcode',coalesce(h.lotcode,''),'quantity',h.ptravailable,'unitListPrice',null,'lineDollarValue',null,
        'photoLinks',coalesce(p.links,'[]'::jsonb),'facts',jsonb_build_object('File',receipt.file_name,
            'Report Date',receipt.logical_date,'Season',h.season,'Available',h.ptravailable,'On Hand',h.ptronhand,
            'Review',h.ptrreviewed,'Open Stock',h.slts,'Hold',h.holdstopcode,'Hold Reason',h.holdstopreason,
            'Spec',h.itemspec,'Change',h.change_type,'Source rows',receipt.raw_row_count),
        'notes',to_jsonb(array_remove(array[h.locationnote,h.salesnote,h.inventorynote],null))
    ) order by h.row_key) into payload
    from page h left join lateral (
        select jsonb_agg('https://kzrnyjsosryejjejliii.supabase.co/storage/v1/object/public/'||bucket||'/'||path
            order by photo_at desc) links from (select bucket,path,photo_at from public.ph_photo_history_assets
            where itemcode=h.itemcode and (locationcode is null or locationcode=h.locationcode)
            order by photo_at desc limit 5) assets
    ) p on true;
    return jsonb_build_object('rows',coalesce(payload,'[]'::jsonb),'total',total);
end $$;
revoke all on function private.drive_read_page_31203(text,text,int,int) from public,anon,authenticated;

create function private.deduplicate_page_31203(doc jsonb) returns jsonb
language sql immutable set search_path='' as $$
    with distinct_rows as (
        select distinct on (md5(((value-'id')-'occurredAt')::text)) value,ordinality
        from jsonb_array_elements(doc->'rows') with ordinality
        order by md5(((value-'id')-'occurredAt')::text),ordinality
    )
    select jsonb_set(doc,'{rows}',coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb)) from distinct_rows
$$;
revoke all on function private.deduplicate_page_31203(jsonb) from public,anon,authenticated;

create function private.drive_folders_31203(p jsonb)
returns jsonb language sql stable set search_path='' as $$
    with params as (
        select coalesce(p->'path','[]'::jsonb) path,coalesce((p->>'page')::int,0) pg,
            coalesce((p->>'pageSize')::int,25) lim
    ), files as (
        select drive_file_id id,logical_date d,file_name fn,raw_row_count n,
            cold_archive is not null cold from public.prod_ph_history_ingest_files
        where status='MOVED' and report_type='DRIVE_AROUND'
    ), groups as (
        select case jsonb_array_length(path) when 0 then to_char(d,'YYYY') when 1 then to_char(d,'YYYY-MM') else id end k,
            max(d) recent, min(fn) fn,sum(n) n,count(*) records,bool_or(cold) cold
        from files cross join params where (path->>0 is null or to_char(d,'YYYY')=path->>0)
            and (path->>1 is null or to_char(d,'YYYY-MM')=path->>1) group by 1
    ), page as (
        select *,jsonb_array_length(path) depth from groups cross join params
        order by recent desc,k offset (select pg*lim from params) limit (select lim from params)
    )
    select jsonb_build_object('total',(select count(*) from groups),'rows',coalesce(jsonb_agg(jsonb_build_object(
        'kind','folder','key',case depth when 0 then 'drive-year:' when 1 then 'drive-month:' else 'drive-file:' end||k,
        'value',k,'label',case depth when 0 then k when 1 then to_char(recent,'FMMonth YYYY') else fn end,
        'subtitle',n||' source rows'||case when depth=2 and cold then ' • archived' when depth=2 then ' • changes' else '' end,
        'recordCount',case when depth=2 then n else records end,'totalValue',null)
        order by recent desc,k),'[]'::jsonb)) from page
$$;
revoke all on function private.drive_folders_31203(jsonb) from public,anon,authenticated;

create or replace function public.historical_archive_read_v2(p_query jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='2s' as $$
declare
    actor_id uuid:=auth.uid();
    global_scope boolean;
    path_value jsonb:=coalesce(p_query->'path','[]'::jsonb);
    folders boolean:=p_query->>'operation'='archive-folders';
    pg integer;
    lim integer;
    base_result jsonb;
begin
    if p_query->>'recordKind' is distinct from 'drive' or coalesce(p_query->>'operation','') not in ('archive-records','archive-folders') then
        base_result:=public.historical_archive_read_v1(p_query);
        if p_query->>'recordKind' in ('orders','reserves') and p_query->>'operation' in ('archive-records','archive-search') then
            return private.deduplicate_page_31203(base_result);
        end if;
        return base_result;
    end if;
    if actor_id is null then
        raise exception using errcode='42501',message='HISTORICAL_ARCHIVE_AUTH_REQUIRED';
    end if;
    perform sales_private.actor(actor_id);
    if exists(select from jsonb_object_keys(p_query) k where k not in
        ('operation','recordKind','path','page','pageSize','view'))
        or (p_query ? 'view' and coalesce(p_query->>'view','') not in ('historical-requests','request-history'))
        or jsonb_typeof(path_value) is distinct from 'array' or (case when folders then jsonb_array_length(path_value)>2 else jsonb_array_length(path_value)<>3 end)
        or exists(select from jsonb_array_elements(path_value) e
           where jsonb_typeof(e)<>'string' or length(e#>>'{}') not between 1 and 500)
        or path_value->>0 !~ '^[0-9]{4}$' or path_value->>1 !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
        or left(path_value->>1,4)<>path_value->>0
        or (p_query ? 'page' and (jsonb_typeof(p_query->'page')<>'number' or p_query->>'page' !~ '^(0|[1-9][0-9]{0,4})$'))
        or (p_query ? 'pageSize' and (jsonb_typeof(p_query->'pageSize')<>'number' or p_query->>'pageSize' !~ '^([1-9][0-9]?|100)$')) then
        raise exception using errcode='22023',message='HISTORICAL_ARCHIVE_QUERY_INVALID';
    end if;
    if private.navigation_module_allowed_v1(actor_id,coalesce(p_query->>'view','historical-requests')) is not true then
        raise exception using errcode='42501',message='HISTORICAL_ARCHIVE_FORBIDDEN';
    end if;
    global_scope:=private.history_dylan_financial_v1(actor_id);
    pg:=coalesce((p_query->>'page')::integer,0);
    lim:=coalesce((p_query->>'pageSize')::integer,25);
    return jsonb_build_object('scope',case when global_scope then 'all' else 'own' end,'financials',global_scope,
        'operation',p_query->>'operation','recordKind','drive','path',path_value,'depth',jsonb_array_length(path_value),'maxDepth',3,
        'page',pg,'pageSize',lim,'generatedAt',clock_timestamp(),'revision','drive:'||(select max(file_date)::text from public.prod_ph_history_ingest_files where report_type='DRIVE_AROUND' and status='MOVED'))
        || case when folders then private.drive_folders_31203(p_query) else private.drive_read_page_31203(path_value->>2,path_value->>1,pg,lim) end;
end $$;
revoke all on function public.historical_archive_read_v2(jsonb) from public,anon;
grant execute on function public.historical_archive_read_v2(jsonb) to authenticated;
commit;
