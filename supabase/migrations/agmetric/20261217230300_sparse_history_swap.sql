-- All three stores have passed the same sealed PostgreSQL 15 comparison before this transaction.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path='';
do $$
begin
    if not pg_try_advisory_xact_lock(hashtext('agmetric-ph-history-20261217'))
        or not pg_try_advisory_xact_lock(hashtext('hold:31203')) then
        raise exception 'History publication busy';
    end if;
end $$;
lock table public.prod_ph_drive_around_history, public.prod_ph_soc_open_orders_history,
    public.prod_ph_soc_reserves_history in access exclusive mode;
do $$
begin
    if exists(table ph_history_31207.invalidated)
        or (select count(*) from ph_history_31207.validated
            where family in ('drive_around','soc_open_orders','soc_reserves'))<>3
        or exists(
            select from public.prod_ph_history_ingest_files f full join ph_history_31207.files s
            using(report_type,drive_file_id,file_date,file_name,file_seq)
            where (f.drive_file_id is null or s.fid is null)
        ) then raise exception 'Source changed since history rehearsal'; end if;
end $$;
grant usage on schema ph_history_31207 to service_role;
grant select on ph_history_31207.files to service_role;
grant execute on function ph_history_31207.restore(jsonb) to service_role;
select ph_history_31207.switch_family(f) from unnest(array['drive_around','soc_open_orders','soc_reserves']) f;

-- The view supplies generated fields through its INSERT trigger.
select ph_history_31207.repoint(
    'prod_private.prod_ph_write_events(text,text,text,timestamptz,int)',
    'and attgenerated=', 'and attname not in (''id'',''report_type'') and attgenerated=');

-- Read only the event identity and hash during incoming row matching.
select ph_history_31207.repoint('prod_private.prod_ph_delta(text,boolean)',
    'from prod_private.prod_ph_event_heads p join public.%I h on h.id=p.event_id',
    $new$from prod_private.prod_ph_event_heads p join (
        select e.id,keys.row_key,encode(e.row_hash,'hex') row_hash
        from ph_history_31207.%I e join ph_history_31207.%I keys using(k)
    ) h on h.id=p.event_id$new$);
select ph_history_31207.repoint('prod_private.prod_ph_delta(text,boolean)',
    '$sql$,t) using f;', '$sql$,lower(f),lower(f)||''_keys'') using f;');

-- Push the file and page selection ahead of the per-key reconstruction. Keep the cold receipts intact.
do $$
declare
    fn regprocedure:='private.drive_read_page_31203(text,text,int,int)';
    d text:=pg_get_functiondef(fn);
    old_branch text;
begin
    old_branch:=substring(d from 'if receipt.cold_archive is not null then.*?end if;');
    if old_branch is null then raise exception 'Cold route drift'; end if;
    perform ph_history_31207.repoint(fn,old_branch,'');
    perform ph_history_31207.repoint(fn,
        'select * from public.prod_ph_drive_around_history where drive_file_id=file_key
        order by row_key offset pg*lim limit lim',
        format($new$
            with page_keys as materialized (
                select e.id,e.k,e.fid,e.row_hash,e.change_type
                from ph_history_31207.drive_around e join ph_history_31207.drive_around_keys keys using(k)
                where fid=(select fid from ph_history_31207.files
                    where drive_file_id=file_key and report_type='DRIVE_AROUND')
                order by keys.row_key offset pg*lim limit lim
            )
            select %s from page_keys e join ph_history_31207.files files using(fid)
            join ph_history_31207.drive_around_keys keys using(k)
            cross join lateral jsonb_populate_record(null::ph_history_31207.prod_ph_drive_around_history,
                ph_history_31207.drive_around_body(e.k,e.fid)) v
        $new$,ph_history_31207.projection('prod_ph_drive_around_history')));
end $$;
select ph_history_31207.repoint('private.drive_folders_31203(jsonb)',
    'cold_archive is not null cold','cold_archive is not null and not exists(
        select from ph_history_31207.files m where m.drive_file_id=prod_ph_history_ingest_files.drive_file_id
            and m.report_type=''DRIVE_AROUND'') cold');

-- Forward learning uses the exact event from each span. The row key never changes within a span.
select ph_history_31207.repoint('private.stage_hold_intervals_31203()',
    'join public.prod_ph_drive_around_history h on h.drive_file_id=f.fid',
    $new$join ph_history_31207.files m on m.drive_file_id=f.fid and m.report_type='DRIVE_AROUND'
    join lateral (
        select e.id,e.change_type,keys.row_key from ph_history_31207.drive_around e
        join ph_history_31207.drive_around_keys keys using(k) where e.fid=m.fid
    ) h on true$new$);
select ph_history_31207.repoint('private.stage_hold_intervals_31203()',
    'from pg_temp.hold_spans s join public.prod_ph_drive_around_history h using(id)',
    $new$from pg_temp.hold_spans s
    cross join lateral (select e.k,e.fid from ph_history_31207.drive_around e where e.id=s.id offset 0) selected
    join ph_history_31207.drive_around_keys keys on keys.k=selected.k
    cross join lateral jsonb_populate_record(null::ph_history_31207.prod_ph_drive_around_history,
        ph_history_31207.drive_around_body(selected.k,selected.fid)
        ||jsonb_build_object('itemcode',keys.itemcode)) h$new$);

drop table public.prod_ph_drive_around_history_wide_31207 restrict;
drop table public.prod_ph_soc_open_orders_history_wide_31207 restrict;
drop table public.prod_ph_soc_reserves_history_wide_31207 restrict;
drop function ph_history_31207.invalidate() restrict;
drop function ph_history_31207.guard_source(text) restrict;
drop function ph_history_31207.check_transfer(text) restrict;
drop function ph_history_31207.seal(text) restrict;
drop function ph_history_31207.digests(text) restrict;
drop function ph_history_31207.verify_rows(text) restrict;
drop function ph_history_31207.load_events(text,int,int) restrict;
drop function ph_history_31207.load_keys(text) restrict;
drop function ph_history_31207.difference_sql(regclass) restrict;
drop function ph_history_31207.switch_family(text) restrict;
drop function ph_history_31207.repoint(regprocedure,text,text) restrict;
drop function ph_history_31207.projection(text) restrict;
drop table ph_history_31207.invalidated restrict;
drop table ph_history_31207.validated restrict;
notify pgrst,'reload schema';
commit;
