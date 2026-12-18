-- Install private routines without altering the publication routes.
begin;
set local lock_timeout='5s';
set local search_path='';

create function ph_history_31207.file_number(f text,source_id text,label text,stamp timestamptz,seq smallint)
returns int language plpgsql set search_path='' as $$
declare n int;
begin
    select fid into n from ph_history_31207.files
    where report_type=upper(f) and drive_file_id=source_id and file_name=label
        and file_date=stamp and file_seq=seq;
    if found then return n; end if;
    perform pg_advisory_xact_lock(hashtext('agmetric-ph-history-20261217'));
    if exists(select from ph_history_31207.files where report_type=upper(f) and
        (file_date,file_seq)>(stamp,seq)) then raise exception 'Earlier report requires predecessor replay'; end if;
    insert into ph_history_31207.files(report_type,drive_file_id,file_name,file_date,file_seq)
    select report_type,drive_file_id,file_name,file_date,file_seq from public.prod_ph_history_ingest_files
    where report_type=upper(f) and drive_file_id=source_id and file_name=label and file_date=stamp and file_seq=seq
    returning fid into strict n;
    return n;
end $$;

create function ph_history_31207.patch(body jsonb,prior jsonb) returns jsonb
language sql immutable set search_path='' as $$
    select coalesce(jsonb_object_agg(k,v),'{}'::jsonb)
    from jsonb_each(body-ph_history_31207.excluded()) cells(k,v)
    where v::text is distinct from coalesce(prior->k,'null'::jsonb)::text
$$;

create function ph_history_31207.publish_event() returns trigger
language plpgsql security definer set search_path='' as $$
declare
    f text:=tg_argv[0];
    number int;
    key_id bigint;
    prior jsonb;
begin
    if tg_table_schema<>'public' or tg_table_name<>ph_history_31207.family_name(f) or tg_op<>'INSERT'
        or new.id is not null or new.itemcode is null or new.warehouseid is distinct from '10-PH'
        or new.report_type is not null and new.report_type<>upper(f)
        or new.row_hash!~'^[0-9a-f]{64}$' then raise exception 'Invalid history event'; end if;
    new.report_type:=upper(f);
    number:=ph_history_31207.file_number(f,new.drive_file_id,new.file_name,new.file_date,new.file_seq);
    new.id:=nextval(pg_get_serial_sequence('ph_history_31207.'||f,'id'));
    execute format('select k from ph_history_31207.%I where row_key=$1 and itemcode=$2',f||'_keys')
        into key_id using new.row_key,new.itemcode;
    if key_id is null then
        key_id:=new.id;
        execute format('insert into ph_history_31207.%I values($1,$2,$3)',f||'_keys')
            using key_id,new.row_key,new.itemcode;
    else
        execute format('select ph_history_31207.%I($1,$2)',f||'_body') into prior using key_id,number-1;
    end if;
    execute format('insert into ph_history_31207.%I(id,k,fid,row_hash,change_type,patch)
        overriding system value values($1,$2,$3,decode($4,''hex''),$5,$6)',f)
        using new.id,key_id,number,new.row_hash,new.change_type,ph_history_31207.patch(to_jsonb(new),prior);
    return new;
end $$;

create function ph_history_31207.switch_family(f text) returns void
language plpgsql set search_path='' as $$
declare
    t text:=ph_history_31207.family_name(f);
    old_seq regclass:=pg_get_serial_sequence('public.'||t,'id')::regclass;
    seq regclass:=pg_get_serial_sequence('ph_history_31207.'||f,'id')::regclass;
    last_id bigint;
begin
    execute format('select max(id) from ph_history_31207.%I',f) into last_id;
    perform setval(seq,greatest(last_id,pg_sequence_last_value(old_seq)));
    execute format('alter table public.%I rename to %I',t,t||'_wide_31207');
    execute format($view$
        create view public.%I with(security_invoker=true) as
        select %s from ph_history_31207.%I e join ph_history_31207.%I keys using(k)
        join ph_history_31207.files files using(fid)
        cross join lateral jsonb_populate_record(null::ph_history_31207.%I,
            ph_history_31207.%I(e.k,e.fid)) v
    $view$,t,ph_history_31207.projection(t),f,f||'_keys',t,f||'_body');
    execute format('alter view public.%I alter column changed_fields set default array[]::text[]',t);
    execute format('alter view public.%I alter column extra_fields set default ''{}''::jsonb',t);
    execute format('create trigger publish_history instead of insert on public.%I
        for each row execute function ph_history_31207.publish_event(%L)',t,f);
    execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
    execute format('grant select,insert on public.%I to service_role',t);
    execute format('grant select on ph_history_31207.%I,ph_history_31207.%I to service_role',f,f||'_keys');
    execute format('grant execute on function ph_history_31207.%I(bigint,int) to service_role',f||'_body');
    execute format('create or replace view public.%I with(security_invoker=true)
        as select * from public.%I order by itemcode,file_date,file_seq,id','v_'||t,t);
end $$;

create function ph_history_31207.repoint(fn regprocedure,old_fragment text,new_fragment text)
returns void language plpgsql set search_path='' as $$
declare d text:=pg_get_functiondef(fn);
begin
    if array_length(string_to_array(d,old_fragment),1) is distinct from 2 then
        raise exception 'Missing or ambiguous route in %',fn;
    end if;
    execute replace(d,old_fragment,new_fragment);
end $$;
revoke all on all functions in schema ph_history_31207 from public,anon,authenticated,service_role;
commit;
