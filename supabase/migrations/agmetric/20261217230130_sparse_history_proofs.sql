-- Bind the disposable record_send proof to the exact live rows, file dictionary and uploaded patches.
begin;
set local lock_timeout='5s';
set local search_path='';
create table ph_history_31207.validated(family text primary key);
create table ph_history_31207.invalidated(family text primary key);
create function ph_history_31207.invalidate() returns trigger language plpgsql security definer set search_path='' as $$
begin
    insert into ph_history_31207.invalidated values(tg_table_name) on conflict do nothing;
    return null;
end $$;

create function ph_history_31207.guard_source(f text) returns void language plpgsql set search_path='' as $$
begin
    execute format('create trigger history_proof_guard after insert or update or delete or truncate on public.%I
        for each statement execute function ph_history_31207.invalidate()',ph_history_31207.family_name(f));
end $$;

create function ph_history_31207.digests(f text)
returns table(family text,bucket int,rows_verified bigint,source_digest bytea)
language plpgsql set search_path='' as $$
declare
    t text:=ph_history_31207.family_name(f);
    start_id bigint:=case when f='drive_around' then 1943033 else 0 end;
begin
    return query execute format($proof$
        select $1,(id/50000)::int,count(*),sha256(string_agg(sha256(record_send(e)),''::bytea order by id))
        from public.%I e where id>$2 group by 2
        union all
        select $1||'_patch',(id/50000)::int,count(*),sha256(string_agg(sha256(record_send(e)),''::bytea order by id))
        from ph_history_31207.%I e group by 2
        union all
        select $1||'_keys',(k/50000)::int,count(*),sha256(string_agg(sha256(record_send(e)),''::bytea order by k))
        from ph_history_31207.%I e group by 2
        union all
        select $1||'_files',0,count(*),sha256(string_agg(sha256(record_send(e)),''::bytea order by fid))
        from ph_history_31207.files e where report_type=upper($1)
    $proof$,t,f,f||'_keys') using f,start_id;
end $$;

create function ph_history_31207.seal(f text) returns bigint language plpgsql set search_path='' as $$
declare n bigint;
begin
    n:=ph_history_31207.verify_rows(f);
    if n<>(case f when 'drive_around' then 3428582 when 'soc_open_orders' then 2916599 else 2752465 end) then
        raise exception 'Unexpected history count % %',f,n;
    end if;
    insert into ph_history_31207.proofs select * from ph_history_31207.digests(f);
    insert into ph_history_31207.validated values(f);
    return n;
end $$;

create function ph_history_31207.check_transfer(f text) returns void language plpgsql set search_path='' as $$
begin
    if not exists(select from pg_trigger where tgrelid=('public.'||ph_history_31207.family_name(f))::regclass
        and tgname='history_proof_guard' and tgenabled='O') then raise exception 'Missing source guard'; end if;
    if exists(
        with expected as (
            select * from ph_history_31207.proofs where family in (f,f||'_patch',f||'_keys',f||'_files')
        )
        select from ph_history_31207.digests(f) a full join expected b using(family,bucket)
        where a.rows_verified is distinct from b.rows_verified or a.source_digest is distinct from b.source_digest
    ) then raise exception 'History transfer mismatch for %',f; end if;
    insert into ph_history_31207.validated values(f);
end $$;

revoke all on all tables in schema ph_history_31207 from public,anon,authenticated,service_role;
revoke all on all functions in schema ph_history_31207 from public,anon,authenticated,service_role;
commit;
