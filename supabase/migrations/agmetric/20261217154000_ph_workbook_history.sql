begin;
set local lock_timeout='5s';
set local statement_timeout='240s';
set local search_path='';
create table prod_private.prod_ph_event_heads (
    family text not null,
    row_key text not null,
    event_id bigint not null,
    primary key(family,row_key),
    unique(family,event_id)
);
alter table prod_private.prod_ph_event_heads enable row level security;
revoke all on prod_private.prod_ph_event_heads from public,anon,authenticated;

-- Store only the current event pointer. The immutable history owns every value.
do $$
declare family text;
begin
    perform pg_advisory_xact_lock(hashtext('agmetric-ph-history-20261217'));
    foreach family in array array['DRIVE_AROUND','SOC_RESERVES','SOC_OPEN_ORDERS'] loop
        execute format($sql$
            insert into prod_private.prod_ph_event_heads
            select $1,row_key,id from (
                select distinct on (row_key) row_key,id,change_type
                from public.%I
                order by row_key,file_date desc,file_seq desc,id desc
            ) latest where change_type<>'REMOVED'
        $sql$, 'prod_ph_'||lower(family)||'_history') using family;
    end loop;
end $$;

create function prod_private.prod_ph_clock(filename text, fallback_at timestamptz)
returns timestamptz language plpgsql stable set search_path='' as $$
declare
    parts text[]:=regexp_match(filename,'(?<![0-9])([0-9]{6})(20[0-9]{6})([0-9]{6})(?![0-9])');
    first_time time;
    second_time time;
    distance numeric;
    wall timestamp;
begin
    if parts is null then
        if filename ~ '[0-9]{8,}' or fallback_at is null then raise exception 'Invalid report clock'; end if;
        return fallback_at;
    end if;
    first_time:=parts[1]::time;
    second_time:=parts[3]::time;
    distance:=abs(extract(epoch from first_time-second_time));
    if distance>15 and abs(distance-43200)>15 then raise exception 'Conflicting Argos timestamps'; end if;
    wall:=parts[2]::date+case when distance>15 then greatest(first_time,second_time) else first_time end;
    if (wall at time zone 'America/Chicago') at time zone 'America/Chicago'<>wall then
        raise exception 'Nonexistent Chicago time';
    end if;
    return wall at time zone 'America/Chicago';
end $$;

create function prod_private.prod_ph_hash(fields jsonb)
returns text language sql immutable set search_path='' as $$
    select encode(sha256(convert_to('{'||string_agg(to_json(key)::text||':'||value::text,',' order by key collate "C")||'}','UTF8')),'hex')
    from jsonb_each(fields)
$$;

create function prod_private.prod_ph_prepare(rows_in jsonb,drive boolean)
returns void language plpgsql set search_path='' as $$
begin
    create temp table ph_incoming on commit drop as
    with source as (
        select value r from jsonb_array_elements(rows_in)
        where upper(value->>'warehouseid') in ('10','10.0','10-PH')
    ), normalized as (
        select case when drive then 'DRIVE_AROUND'
            when upper(r->>'isreserve') in ('Y','YES','TRUE','1','RESERVE') then 'SOC_RESERVES'
            when upper(coalesce(r->>'isreserve','')) in ('N','NO','FALSE','0','') then 'SOC_OPEN_ORDERS'
        end family, cells.fields,
        encode(sha256(convert_to('['||
            case when drive then '' else to_json(coalesce(r->>'transactionnumber',''))::text||','||
                to_json(coalesce(r->>'consigneeidentityid',''))::text||',' end||
            to_json(r->>'itemcode')::text||','||to_json(coalesce(r->>'lotcode',''))::text||','||
            to_json(coalesce(r->>'locationcode',''))::text||']','UTF8')),'hex') base
        from source cross join lateral (
            select jsonb_object_agg(k,case
                when k='warehouseid' then '10-PH'
                when k=any(array['requestdate','invoicedate','holdstopbegindate','holdstopenddate','locationnotedate',
                    'salesnotebegindate','hsreasonbegin','suspendto','planstart']) and v ~ '^[0-9]{5}(\.0+)?$'
                    then (date '1899-12-30'+v::numeric::int)::text
                when k ~ 'price$|peritem$|percentage$|^(ordertotal|equivunit|dropweight|extunitmerchshipped|exteunitshipped|ptronhand|ptravailable|ptrreviewed|seasonoh|seasonavailable|seasondemand|seasonsupply|quantityordered|quantityshipped|wingdingunits|extptronhand|extequivunit)$'
                    and v ~ '^[+-]?[0-9]+(\.[0-9]+)?$' then trim_scale(v::numeric)::text
                else v end) fields
            from (select case when key='salesnote_1' then 'salesnote_2' else replace(key,'_','') end k,value v
                from jsonb_each_text(r) where key not in ('sales_rep','unique_id') and value<>''
                and (drive or key<>'contsize' or value<>coalesce(nullif(r->>'printedcontainercode',''),'-'))) cells
        ) cells
    )
    select family,base,fields,prod_private.prod_ph_hash(fields) as hash from normalized;
    if exists(select from pg_temp.ph_incoming where family is null or base is null)
        or (select count(*) from pg_temp.ph_incoming)<>jsonb_array_length(rows_in) then
        raise exception 'Unverified Park Hill snapshot';
    end if;
    analyze pg_temp.ph_incoming;
end $$;

create function prod_private.prod_ph_typed(body jsonb,dates text[],numbers text[])
returns jsonb language plpgsql immutable set search_path='' as $$
declare
    k text;
    v text;
    d date;
    extra jsonb:='{}';
begin
    foreach k in array dates loop
        v:=body->>k;
        if v is null or v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then continue; end if;
        extra:=extra||jsonb_build_object(k,v);
        begin
            if v ~ '^[0-9]{5}\.[0-9]+$' then d:=date '1899-12-30'+floor(v::numeric)::int;
            elsif v ~ '^[0-9]{1,2}/[0-9]{1,2}/(19|20)[0-9]{2}( |$)' then d:=split_part(v,' ',1)::date;
            else d:=null; end if;
        exception when datetime_field_overflow or invalid_datetime_format then d:=null;
        end;
        body:=jsonb_set(body,array[k],coalesce(to_jsonb(d),'null'));
    end loop;
    foreach k in array numbers loop
        v:=body->>k;
        if v is null or v ~ '^-?[0-9]+(\.[0-9]+)?$' then continue; end if;
        extra:=extra||jsonb_build_object(k,v);
        v:=replace(replace(v,'$',''),',','');
        if v ~ '^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]{1,2})?$' then
            body:=jsonb_set(body,array[k],to_jsonb(v::numeric));
        else body:=body-k; end if;
    end loop;
    return body||jsonb_build_object('extra_fields',extra);
end $$;

create function prod_private.prod_ph_delta(f text, suppress boolean)
returns void language plpgsql set search_path='' as $$
declare
    t text:='prod_ph_'||lower(f)||'_history';
    meta text[]:=array['id','file_date','file_name','file_seq','change_type','changed_fields',
        'row_key','row_hash','extra_fields','report_type','drive_file_id'];
begin
    execute format($sql$
        create temp table ph_prior on commit drop as
        select h.row_key,h.row_hash,split_part(h.row_key,':',1) base,
            split_part(h.row_key,':',2)::int slot, h.id,
            row_number() over(partition by h.row_hash order by h.row_key) occurrence
        from prod_private.prod_ph_event_heads p join public.%I h on h.id=p.event_id
        where p.family=$1
    $sql$,t) using f;
    analyze pg_temp.ph_prior;
    create temp table ph_matched on commit drop as
    with incoming as (
        select *,row_number() over(partition by hash) occurrence from pg_temp.ph_incoming where family=f
    ), paired as materialized (
        select i.*,p.row_key from incoming i left join pg_temp.ph_prior p
            on p.row_hash=i.hash and p.occurrence=i.occurrence
    ), free as (
        select p.*,row_number() over(partition by p.base order by slot) n from pg_temp.ph_prior p
        where not exists(select from paired where row_key=p.row_key)
    ), unmatched as (
        select *,row_number() over(partition by base order by hash) n from paired where row_key is null
    ), slots as (select base,max(slot) hi from pg_temp.ph_prior group by base)
    select coalesce(p.row_key,i.base||':'||(coalesce(s.hi,0)+i.n)) row_key,
        i.fields,i.hash,p.id from unmatched i left join free p using(base,n) left join slots s using(base)
    union all select row_key,null,null,null from paired where row_key is not null;
    analyze pg_temp.ph_matched;
    execute format($sql$
        create temp table ph_events on commit drop as
        with pending as (
            select * from pg_temp.ph_matched where hash is not null
            union all select row_key,null,null,id from pg_temp.ph_prior p where not $1 and
                not exists(select from pg_temp.ph_matched m where m.row_key=p.row_key)
        )
        select x.*,((jsonb_strip_nulls(to_jsonb(h))-$2)||h.extra_fields) prior
        from pending x left join public.%I h on h.id=x.id
    $sql$,t) using suppress,meta;
end $$;

create function prod_private.prod_ph_write_events(f text,fileid text,label text,stamp timestamptz,seq int)
returns void language plpgsql set search_path='' as $$
declare
    t text:='prod_ph_'||lower(f)||'_history';
    names text;
    dates text[];
    numbers text[];
    measures text[]:=array['ptronhand','ptravailable','ptrreviewed','seasonoh','seasonavailable',
        'seasondemand','seasonsupply','quantityordered','quantityshipped','wingdingunits','extptronhand','extequivunit'];
begin
    select string_agg(quote_ident(attname),',' order by attnum),
        array_agg(attname::text) filter(where atttypid='date'::regtype),
        array_agg(attname::text) filter(where atttypid='numeric'::regtype) into strict names,dates,numbers
    from pg_attribute where attrelid=('public.'||t)::regclass and attnum>0 and not attisdropped
        and attgenerated='' and attidentity='';
    delete from prod_private.prod_ph_event_heads p using pg_temp.ph_events e
        where p.family=f and e.row_key=p.row_key and e.fields is null;
    execute format($sql$
        with bodies as (
            select e.*,coalesce(fields,(select jsonb_object_agg(key,case when key=any($6) then '0' else value end)
                from jsonb_each_text(prior))) as body from pg_temp.ph_events e
        ), projected as materialized (
            select jsonb_populate_record(null::public.%I,prod_private.prod_ph_typed(body,$7,$8)||jsonb_build_object(
                'file_name',$2,'file_date',$3,'file_seq',$4,'drive_file_id',$1,'row_key',row_key,
                'row_hash',coalesce(hash,prod_private.prod_ph_hash(body)),
                'change_type',case when fields is null then 'REMOVED' when id is null then 'INITIAL' else 'CHANGED' end,
                'changed_fields',case when fields is null then array['_removed'] else array(
                    select k from jsonb_object_keys(coalesce(prior,'{}')||fields) keys(k)
                    where fields->>k is distinct from prior->>k order by k) end)) r from bodies
        ), written as (
            insert into public.%I (%s) select %s from (select (r).* from projected) v
            returning row_key,id,change_type
        )
        insert into prod_private.prod_ph_event_heads select $5,row_key,id from written where change_type<>'REMOVED'
        on conflict(family,row_key) do update set event_id=excluded.event_id
    $sql$,t,t,names,names) using fileid,label,stamp,seq,f,measures,dates,numbers;
    drop table pg_temp.ph_events,pg_temp.ph_prior,pg_temp.ph_matched restrict;
end $$;

create function prod_private.prod_ph_record(f text,source_file jsonb,stamp timestamptz,physical text)
returns void language plpgsql set search_path='' as $$
declare
    day date:=(stamp at time zone 'America/Chicago')::date;
    n int;
    seq int;
    label text;
    fingerprint text;
    med numeric;
    suppress boolean;
    duplicate text;
    folder text;
    fileid text:=source_file->>'file_id';
    base_name text:=source_file->>'file_name';
    i int:=0; c int:=0; d int:=0;
begin
    select count(*),encode(sha256(convert_to('['||string_agg('"'||hash||'"',',' order by hash)||']','UTF8')),'hex')
        into n,fingerprint from pg_temp.ph_incoming where family=f;
    if n=0 then return; end if;
    select max(file_seq)+1,min(drive_file_id) filter(where content_hash=fingerprint and deduplicated_against is null)
        into seq,duplicate from public.prod_ph_history_ingest_files where logical_date=day and report_type=f;
    seq:=coalesce(seq,1);
    label:=case f when 'DRIVE_AROUND' then 'Drive Around' when 'SOC_RESERVES' then 'SOC Reserves' else 'SOC Open Order' end
        ||' '||to_char(day,'MM/DD/YYYY')||' '||lpad(seq::text,greatest(2,length(seq::text)),'0');
    select percentile_cont(.5) within group(order by raw_row_count) into med from (
        select raw_row_count from public.prod_ph_history_ingest_files where report_type=f
        and deduplicated_against is null order by logical_date desc,file_seq desc limit 7) s;
    suppress:=duplicate is not null or n*2<coalesce(med,0);
    if duplicate is null then
        perform prod_private.prod_ph_delta(f,suppress);
        select count(*) filter(where id is null),count(*) filter(where id is not null and fields is not null),
            count(*) filter(where fields is null) into i,c,d from pg_temp.ph_events;
    end if;
    select dest_folder_id into strict folder from public.prod_ph_history_ingest_files
        where report_type=f order by logical_date desc,file_seq desc limit 1;
    insert into public.prod_ph_history_ingest_files(drive_file_id,report_type,mixed_source_split,original_name,file_name,
        disk_name,content_hash,deduplicated_against,logical_date,physical_dest_folder_id,file_date,file_seq,date_parse_source,
        source_folder_id,dest_folder_id,raw_row_count,rows_initial,rows_changed,rows_removed,tombstones_suppressed,status)
    values(fileid,f,(select count(distinct family)>1 from pg_temp.ph_incoming),base_name,label,
        coalesce((select disk_name from public.prod_ph_history_ingest_files where drive_file_id=fileid limit 1),
            label||coalesce(substring(base_name from '(\.[a-zA-Z0-9]+)$'),'')),fingerprint,duplicate,day,physical,
        stamp,seq,case when base_name ~ '[0-9]{20}' then 'argos' else 'drive' end,source_file->>'pending',folder,n,i,c,d,suppress,'COMMITTED');
    if duplicate is null then perform prod_private.prod_ph_write_events(f,fileid,label,stamp,seq); end if;
end $$;

create function prod_private.prod_ph_publish(route text,source_file jsonb,rows_in jsonb)
returns text language plpgsql set search_path='' as $$
declare
    drive boolean:=route='PH_DRIVE_AROUND';
    stamp timestamptz:=prod_private.prod_ph_clock(source_file->>'file_name',(source_file->>'modified_at')::timestamptz);
    physical text;
    pending text;
    f text;
    result text;
begin
    perform pg_advisory_xact_lock(hashtext('agmetric-ph-history-20261217'));
    select disk_name into result from public.prod_ph_history_ingest_files where drive_file_id=source_file->>'file_id' limit 1;
    if found then return result; end if;
    select src,dest into strict pending,physical from (values
        ('PH_DRIVE_AROUND','1ZPJCODzesLRsAx6Sck5e3SpFBtWL43Lh','1opPWPWYIb0zoqjahwstTvwZTQUVcqP68'),
        ('PH_SOC_RESERVES','1qlbdG_W4oi4jTd6oUErYvX6xjoZzgTIu','1CJdmxfqtgJNztWhSxyWRhZ3gnPKyLSpv'),
        ('PH_SOC_OPEN','1G1AskBjSKcnMI5MLKnPfJgBEn9KFRY-y','1P4pY1K9q_YDGUMlTVV9KWmYcC-46HIa1')
    ) as paths(k,src,dest) where k=route;
    perform prod_private.prod_ph_prepare(rows_in,drive);
    for f in select family from pg_temp.ph_incoming group by family order by count(*) desc,(family=case route when 'PH_SOC_RESERVES' then 'SOC_RESERVES' else 'SOC_OPEN_ORDERS' end) desc,family loop
        if exists(select from public.prod_ph_history_ingest_files where report_type=f
            and deduplicated_against is null and file_date>stamp) then raise exception 'Earlier report requires predecessor replay'; end if;
        perform prod_private.prod_ph_record(f,source_file||jsonb_build_object('pending',pending),stamp,physical);
    end loop;
    drop table pg_temp.ph_incoming restrict;
    select disk_name into strict result from public.prod_ph_history_ingest_files where drive_file_id=source_file->>'file_id' limit 1;
    return result;
end $$;

revoke all on function prod_private.prod_ph_typed(jsonb,text[],text[]),prod_private.prod_ph_publish(text,jsonb,jsonb),
    prod_private.prod_ph_record(text,jsonb,timestamptz,text),
    prod_private.prod_ph_write_events(text,text,text,timestamptz,integer),
    prod_private.prod_ph_delta(text,boolean),prod_private.prod_ph_prepare(jsonb,boolean),
    prod_private.prod_ph_hash(jsonb),prod_private.prod_ph_clock(text,timestamptz)
from public,anon,authenticated;

do $$
declare
    src text:=pg_get_functiondef('public.prod_drop_bulk_publish(text,jsonb,jsonb)'::regprocedure);
    anchor text:='receipt := public.prod_gnc_publish_erp_import(import_id);';
begin
    if position(anchor in src)=0 or position('prod_ph_publish' in src)>0 then raise exception 'Unexpected publisher'; end if;
    execute replace(src,anchor,anchor||$patch$
    if p_target_key in ('PH_SOC_OPEN','PH_SOC_RESERVES','PH_DRIVE_AROUND') then
        if receipt->>'status' is distinct from 'published' or receipt->>'file_id' is distinct from p_file->>'file_id'
            or (receipt->>'row_count')::integer is distinct from expected then raise exception 'Incomplete ERP receipt'; end if;
        receipt:=receipt||jsonb_build_object('archive_name',prod_private.prod_ph_publish(p_target_key,p_file,p_rows));
    end if;$patch$);
end $$;

create function public.prod_ph_confirm_archive(p_id text,p_name text,p_folder text)
returns integer language plpgsql security definer set search_path='' as $$
declare n int;
begin
    update public.prod_ph_history_ingest_files set status='MOVED',moved_at=coalesce(moved_at,clock_timestamp())
        where drive_file_id=p_id and disk_name=p_name and physical_dest_folder_id=p_folder;
    get diagnostics n=row_count;
    if n=0 or n<>(select count(*) from public.prod_ph_history_ingest_files where drive_file_id=p_id) then
        raise exception 'Unmatched history receipt';
    end if;
    return n;
end $$;
revoke all on function public.prod_ph_confirm_archive(text,text,text) from public,anon,authenticated;
grant execute on function public.prod_ph_confirm_archive(text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
