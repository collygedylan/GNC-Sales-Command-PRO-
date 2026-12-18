-- The immutable input and the generated layout must have identical column types and order.
begin;
set local lock_timeout='5s';
set local search_path='';
create function ph_history_31207.family_name(f text) returns text
language plpgsql immutable set search_path='' as $$
begin
    if f is null or f not in ('drive_around','soc_open_orders','soc_reserves') then
        raise exception 'Unknown history route';
    end if;
    return 'prod_ph_'||f||'_history';
end $$;

create function ph_history_31207.excluded() returns text[]
language sql immutable set search_path='' as $$
    select array['id','itemcode','row_key','file_date','file_name','file_seq','drive_file_id',
        'report_type','change_type','row_hash']::text[]
$$;

create function ph_history_31207.difference_sql(t regclass) returns text
language sql stable set search_path='' as $$
    select string_agg(format(
        '(%1$L,case when (body).%1$I%2$s is distinct from (prior).%1$I%2$s
         then coalesce(to_jsonb((body).%1$I),''null''::jsonb) end)',
        attname,case when atttypid in ('numeric'::regtype,'jsonb'::regtype) then '::text' else '' end),
        ',' order by attnum)
    from pg_attribute where attrelid=t and attnum>0 and not attisdropped
        and not(attname=any(ph_history_31207.excluded()))
$$;

create function ph_history_31207.load_keys(f text) returns void
language plpgsql set search_path='' as $$
declare t text:=ph_history_31207.family_name(f);
begin
    execute format('insert into ph_history_31207.%I select min(id),row_key,min(itemcode)
        from public.%I group by row_key',f||'_keys',t);
    execute format('analyze ph_history_31207.%I',f||'_keys');
end $$;

-- Each bucket includes the entire chronology of its keys. No event boundary can split a key.
create function ph_history_31207.load_events(f text, bucket int, buckets int) returns bigint
language plpgsql set search_path='' as $$
declare
    t text:=ph_history_31207.family_name(f);
    n bigint;
begin
    if bucket<0 or bucket>=buckets or buckets not between 1 and 16 then raise exception 'Invalid partition'; end if;
    execute format($insert$
        insert into ph_history_31207.%I(id,k,fid,row_hash,change_type,patch) overriding system value
        select (body).id,k,fid,decode((body).row_hash,'hex'),(body).change_type,
        case when (prior).id is null then
            jsonb_strip_nulls(to_jsonb(body)-ph_history_31207.excluded()-'extra_fields')
                ||jsonb_build_object('extra_fields',(body).extra_fields)
        else (select coalesce(jsonb_object_agg(field,value),'{}'::jsonb)
            from (values %s) cells(field,value) where value is not null)
        end
        from (
            select k,fid,e as body,lag(e) over(partition by k order by fid) prior
            from public.%I e join ph_history_31207.%I keys using(row_key,itemcode)
            join ph_history_31207.files using(report_type,drive_file_id,file_name,file_date,file_seq)
            where mod(k,$1)=$2
        ) events
    $insert$,f,ph_history_31207.difference_sql(('public.'||t)::regclass),t,f||'_keys')
    using buckets,bucket;
    get diagnostics n=row_count;
    return n;
end $$;

create function ph_history_31207.projection(t text) returns text
language sql stable set search_path='' as $$
    select string_agg(case
        when attname in ('row_key','itemcode') then 'keys.'||quote_ident(attname)
        when attname in ('id','change_type') then 'e.'||quote_ident(attname)
        when attname='row_hash' then 'encode(e.row_hash,''hex'') as row_hash'
        when attname in ('file_date','file_name','file_seq','drive_file_id','report_type')
            then 'files.'||quote_ident(attname)
        else 'v.'||quote_ident(attname) end,',' order by attnum)
    from pg_attribute where attrelid=('ph_history_31207.'||t)::regclass and attnum>0 and not attisdropped
$$;

create function ph_history_31207.verify_rows(f text) returns bigint
language plpgsql set search_path='' as $$
declare
    t text:=ph_history_31207.family_name(f);
    mismatch bigint;
    total bigint;
    verified bigint;
begin
    execute format('analyze ph_history_31207.%I',f);
    execute format('select count(*) from public.%I',t) into total;
    execute format($verify$
        with rebuilt as (
            select %s from (
                select id,k,fid,row_hash,change_type,
                    ph_history_31207.restore(patch) over(partition by k order by fid) as body
                from ph_history_31207.%I
            ) e join ph_history_31207.%I keys using(k) join ph_history_31207.files files using(fid)
            cross join lateral jsonb_populate_record(null::ph_history_31207.%I,e.body) v
        )
        select count(*),count(*) filter(where record_send(src) is distinct from record_send(h))
        from rebuilt h left join public.%I src using(id)
    $verify$,ph_history_31207.projection(t),f,f||'_keys',t,t) into verified,mismatch;
    if total<>verified or mismatch<>0 or total=0 then
        raise exception 'Parity rejected %: % source, % rebuilt, % unequal',f,total,verified,mismatch;
    end if;
    return verified;
end $$;
revoke all on all functions in schema ph_history_31207 from public,anon,authenticated,service_role;
commit;
