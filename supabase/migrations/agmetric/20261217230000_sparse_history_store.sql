-- Prepare outside the publication transaction. The existing heads continue to serve reads and writes.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
set local search_path='';
create schema ph_history_31207;
revoke all on schema ph_history_31207 from public,anon,authenticated;
alter default privileges in schema ph_history_31207 revoke execute on functions from public;

create table ph_history_31207.files (
    fid int generated always as identity primary key,
    report_type text not null,
    drive_file_id text not null,
    file_name text not null,
    file_date timestamptz not null,
    file_seq smallint not null check(file_seq>0),
    unique(drive_file_id,report_type),
    foreign key(drive_file_id,report_type) references public.prod_ph_history_ingest_files(drive_file_id,report_type)
);
insert into ph_history_31207.files(report_type,drive_file_id,file_name,file_date,file_seq)
select report_type,drive_file_id,file_name,file_date,file_seq
from public.prod_ph_history_ingest_files
where report_type in ('DRIVE_AROUND','SOC_OPEN_ORDERS','SOC_RESERVES')
order by file_date,file_seq,drive_file_id collate "C",report_type collate "C";

create aggregate ph_history_31207.restore(jsonb) (
    sfunc=pg_catalog.jsonb_concat, stype=jsonb, initcond='{}', parallel=safe
);

create function ph_history_31207.create_store(f text) returns void
language plpgsql set search_path='' as $$
declare
    t text:='prod_ph_'||f||'_history';
    names text;
begin
    select string_agg(format('%I %s',attname,format_type(atttypid,atttypmod)),',' order by attnum)
    into strict names from pg_attribute where attrelid=('public.'||t)::regclass and attnum>0 and not attisdropped;
    execute format('create type ph_history_31207.%I as (%s)',t,names);
    execute format('create table ph_history_31207.%I (
        k bigint primary key,row_key text not null unique,itemcode text not null)',f||'_keys');
    execute format('create index on ph_history_31207.%I(itemcode,k)',f||'_keys');
    execute format('create table ph_history_31207.%I (
        id bigint generated always as identity primary key,
        k bigint not null references ph_history_31207.%I(k),
        fid int not null references ph_history_31207.files(fid),
        row_hash bytea not null check(octet_length(row_hash)=32),
        change_type text not null check(change_type in (''INITIAL'',''CHANGED'',''REMOVED'')),
        patch jsonb not null check(jsonb_typeof(patch)=''object''),
        unique(k,fid))',f,f||'_keys');
    execute format('create index on ph_history_31207.%I(fid,k)',f);
    execute format($sql$
        create function ph_history_31207.%I(key_id bigint,until_file int)
        returns jsonb language sql stable set search_path='' as $body$
            select ph_history_31207.restore(patch order by fid)
            from ph_history_31207.%I where k=key_id and fid<=until_file
        $body$
    $sql$,f||'_body',f);
end $$;
select ph_history_31207.create_store(f) from unnest(array['drive_around','soc_open_orders','soc_reserves']) f;
drop function ph_history_31207.create_store(text) restrict;

create table ph_history_31207.proofs(
    family text not null, bucket int not null, rows_verified bigint not null,
    source_digest bytea not null, primary key(family,bucket)
);
revoke all on all tables in schema ph_history_31207 from public,anon,authenticated,service_role;
revoke all on all functions in schema ph_history_31207 from public,anon,authenticated,service_role;
commit;
