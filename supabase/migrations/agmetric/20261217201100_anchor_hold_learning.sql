begin;
set local lock_timeout='5s';
set local statement_timeout='240s';
set local statement_timeout='120s';
lock table public.ph_hold_stop_itemcode_cycles in share mode;
create table private.hold_baseline_31203 as table public.ph_hold_stop_itemcode_cycles;
alter table private.hold_baseline_31203 add primary key(unique_id),add unique(itemcode,episode_number);
alter table private.hold_baseline_31203 enable row level security;
revoke all on private.hold_baseline_31203 from public,anon,authenticated,service_role;

create function private.freeze_episode_31203() returns trigger language plpgsql set search_path='' as $$
begin
    raise exception 'Historical episode baseline is immutable';
end $$;
create trigger preserve_hold_baseline before insert or update or delete or truncate
on private.hold_baseline_31203 for each statement execute function private.freeze_episode_31203();

do $$
begin
    if pg_total_relation_size('private.hold_baseline_31203')>=150000000 then
        raise exception 'Frozen learning exceeds authorized budget';
    end if;
    if (select count(*) from private.hold_baseline_31203)<>16946 or exists(
        select from private.hold_baseline_31203 b full join public.ph_hold_stop_itemcode_cycles c using(unique_id)
        where to_jsonb(b) is distinct from to_jsonb(c) or b.episode_start_date>date '2026-09-04'
           or b.episode_release_date>date '2026-09-04'
    ) then
        raise exception 'Baseline parity failed';
    end if;
end $$;

-- One key pointer per active physical row, one receipt per consumed manifest.
create table private.hold_key_31203(row_key text primary key,event_id bigint not null);
create table private.hold_clock_31203(
    file_rank integer primary key,file_id text not null unique,stamp timestamptz not null,
    seq integer not null,observed date not null,items integer not null
);
create table private.hold_coverage_31203(
    itemcode text primary key,rows_file_count integer,row_history_first_file_date date,row_history_last_file_date date
);
insert into private.hold_coverage_31203
select itemcode,rows_file_count,row_history_first_file_date,row_history_last_file_date
from public.ph_hold_stop_itemcode_summaries;
revoke all on private.hold_key_31203,private.hold_clock_31203,private.hold_coverage_31203
from public,anon,authenticated,service_role;
insert into private.hold_clock_31203
select 1096,drive_file_id,file_date,file_seq,logical_date,3083162
from public.prod_ph_history_ingest_files where report_type='DRIVE_AROUND'
and status='MOVED' and drive_file_id='1264NcYA0ELXGTcKdwZkPlc-GO8bAwA9R' and logical_date=date '2026-09-04';
insert into private.hold_key_31203
select row_key,id from (
    select distinct on (h.row_key) h.row_key,h.id,h.change_type
    from public.prod_ph_drive_around_history h join private.hold_clock_31203 c
    on (h.file_date,h.file_seq)<=(c.stamp,c.seq)
    order by h.row_key,h.file_date desc,h.file_seq desc,h.id desc
) q where change_type<>'REMOVED';

do $$
begin
    if (select count(*) from private.hold_key_31203)<>9411 then
        raise exception 'Sept 4 closing file did not reconstruct to 9411 keys';
    end if;
end $$;


create function private.stage_hold_files_31203(until_date date) returns integer
language plpgsql set search_path='' as $$
declare
    cursor_row private.hold_clock_31203;
    pending integer;
begin
    perform pg_advisory_xact_lock(hashtext('hold:31203'));
    select * into strict cursor_row from private.hold_clock_31203 order by file_rank desc limit 1;
    create temporary table hold_incoming on commit drop as
    select (cursor_row.file_rank+row_number() over(order by file_date,file_seq))::int r,
        drive_file_id fid,file_name fn,logical_date d,file_date stamp,file_seq seq,raw_row_count n,
        rows_initial+rows_changed+rows_removed events,tombstones_suppressed suppressed
    from public.prod_ph_history_ingest_files f
    where report_type='DRIVE_AROUND' and status='MOVED' and logical_date>date '2026-09-04'
        and logical_date<=coalesce(until_date,'infinity'::date)
        and not exists(select from private.hold_clock_31203 c where c.file_id=f.drive_file_id);
    get diagnostics pending=row_count;
    if exists(select from pg_temp.hold_incoming where suppressed or (stamp,seq)<=(cursor_row.stamp,cursor_row.seq))
       or exists(select from pg_temp.hold_incoming group by stamp,seq having count(*)<>1) then
        raise exception 'Ambiguous order or suppressed removals require source membership';
    end if;
    return pending;
end $$;

create function private.stage_hold_intervals_31203() returns void
language plpgsql set search_path='' as $$
begin
    create temporary table hold_changes on commit drop as
    select f.r,h.row_key,h.id,h.change_type from pg_temp.hold_incoming f
    join public.prod_ph_drive_around_history h on h.drive_file_id=f.fid;
    if exists(select from pg_temp.hold_incoming f left join pg_temp.hold_changes c using(r)
              group by f.r,f.events having count(c.id)<>f.events) then
        raise exception 'Incomplete event set';
    end if;
    create temporary table hold_spans on commit drop as
    with timeline as (
        select 0 r,row_key,event_id id,'SEED' change_type from private.hold_key_31203
        union all table pg_temp.hold_changes
    )
    select *,lead(r) over(partition by row_key order by r) next_rank from timeline;
    create temporary table hold_rows on commit drop as
    select f.r,upper(btrim(h.itemcode)) item,upper(btrim(h.holdstopcode)) code,
        nullif(btrim(h.holdstopreason),'') reason,h.commonname,h.genusname,h.contsize
    from pg_temp.hold_spans s join public.prod_ph_drive_around_history h using(id)
    join pg_temp.hold_incoming f on f.r>=s.r and f.r<coalesce(s.next_rank,2147483647)
    where s.change_type<>'REMOVED';
    if exists(select from pg_temp.hold_incoming f left join pg_temp.hold_rows h using(r)
              group by f.r,f.n having count(h.r)<>f.n) then
        raise exception 'Physical row count mismatch';
    end if;
    delete from private.hold_key_31203 k using pg_temp.hold_spans s
        where s.next_rank is null and s.change_type='REMOVED' and k.row_key=s.row_key;
    insert into private.hold_key_31203
        select row_key,id from pg_temp.hold_spans where next_rank is null and r>0 and change_type<>'REMOVED'
        on conflict(row_key) do update set event_id=excluded.event_id;
end $$;

create function private.stage_hold_episodes_31203() returns void
language plpgsql set search_path='' as $$
begin
    create temporary table hold_items on commit drop as
    select r,item,max(code) filter(where code in ('H','S')) code,min(reason) reason,
        min(commonname) commonname,min(genusname) genus,min(contsize) contsize
    from pg_temp.hold_rows where item<>'' group by r,item;
    create temporary table hold_groups on commit drop as
    with prior as (
        select itemcode item,max(episode_number) prev,bool_or(episode_release_date is null) active
        from public.ph_hold_stop_itemcode_cycles group by itemcode
    ), transitions as (
        select i.*,coalesce(prev,0) prev,lag(code is not null,1,coalesce(active,false))
          over(partition by item order by r) was_blocked
        from pg_temp.hold_items i left join prior using(item)
    ), numbered as (
        select *,prev+sum((code is not null and not was_blocked)::integer)
            over(partition by item order by r) ep
        from transitions
    )
    select item,ep::integer,min(r) filter(where code is not null) first_rank,
        min(r) filter(where code is null) released,
        (array_agg(code order by r))[1] code,(array_remove(array_agg(reason order by r),null))[1] reason,
        (array_agg(commonname order by r))[1] commonname,(array_agg(genus order by r))[1] genus,
        (array_agg(contsize order by r))[1] contsize,
        array_agg(distinct code) filter(where code is not null) codes,
        array_agg(distinct reason) filter(where reason is not null and code is not null) reasons,
        array_agg(r order by r) filter(where code is not null) ranks
    from numbered where code is not null or was_blocked group by item,ep;
end $$;

create function private.hold_gdd_31203(started date,released date) returns numeric
language sql stable strict set search_path='' as $$
    select coalesce(round(sum(coalesce(daily_gdd_base_50,
        greatest((coalesce(temperature_high_f,0)+coalesce(temperature_low_f,0))/2.0-50,0)))::numeric,2),0)
    from public.ph_weather_daily where lower(coalesce(station_key,'park_hill_ok'))='park_hill_ok'
        and date>started and date<=released
$$;

create function private.apply_hold_episodes_31203() returns integer
language plpgsql set search_path='' as $$
declare
    affected integer;
begin
    insert into public.ph_hold_stop_itemcode_cycles as target (
        unique_id,itemcode,episode_number,blocked_code,episode_start_date,start_file_id,start_file_name,
        start_canonical_sequence,start_file_rank,episode_release_date,release_file_id,release_file_name,
        release_canonical_sequence,release_file_rank,days_blocked,snapshot_count,commonname,genus,contsize,
        holdstopreason,holdstopreasons,hold_reason_category,hold_reason_categories,blocked_codes,
        gdd_base_50_to_release,source_snapshot_ids,source_file_ids,source_file_names,snapshot,created_at,updated_at)
    select coalesce(c.unique_id,encode(extensions.digest('ph-hs-cycle|'||g.item||'|'||g.ep||'|'||a.fid,'sha256'),'hex')),
        g.item,g.ep,coalesce(c.blocked_code,g.code),coalesce(c.episode_start_date,a.d),coalesce(c.start_file_id,a.fid),
        coalesce(c.start_file_name,a.fn),coalesce(c.start_canonical_sequence,a.seq),coalesce(c.start_file_rank,a.r),
        b.d,b.fid,b.fn,b.seq,b.r,b.d-coalesce(c.episode_start_date,a.d),
        coalesce(c.snapshot_count,0)+coalesce(cardinality(g.ranks),0),coalesce(c.commonname,g.commonname),
        coalesce(c.genus,g.genus),coalesce(c.contsize,g.contsize),coalesce(c.holdstopreason,g.reason),
        array(select distinct v from unnest(c.holdstopreasons||g.reasons) v order by v),
        coalesce(c.hold_reason_category,public.v2_classify_hold_reason(g.reason)),
        array(select distinct category from (select unnest(c.hold_reason_categories) category
            union select public.v2_classify_hold_reason(v) from unnest(g.reasons) v) q order by category),
        array(select distinct v from unnest(c.blocked_codes||g.codes) v order by v),
        private.hold_gdd_31203(coalesce(c.episode_start_date,a.d),b.d),
        c.source_snapshot_ids||trace.ids,c.source_file_ids||trace.files,c.source_file_names||trace.names,
        coalesce(c.snapshot,'{}'::jsonb)||jsonb_build_object('refresh_mode','forward','itemcode',g.item,
            'episode_number',g.ep,'start_file_rank',coalesce(c.start_file_rank,a.r),'release_file_rank',b.r),
        coalesce(c.created_at,now()),now()
    from pg_temp.hold_groups g left join public.ph_hold_stop_itemcode_cycles c
        on c.itemcode=g.item and c.episode_number=g.ep
    left join pg_temp.hold_incoming a on a.r=g.first_rank left join pg_temp.hold_incoming b on b.r=g.released
    cross join lateral (
        select array_agg(encode(extensions.digest('ph-hs-snapshot|'||g.item||'|'||fid,'sha256'),'hex') order by r) ids,
            array_agg(fid order by r) files,array_agg(fn order by r) names
        from pg_temp.hold_incoming where r=any(g.ranks)
    ) trace
    on conflict(unique_id) do update set episode_release_date=excluded.episode_release_date,
        release_file_id=excluded.release_file_id,release_file_name=excluded.release_file_name,
        release_canonical_sequence=excluded.release_canonical_sequence,release_file_rank=excluded.release_file_rank,
        days_blocked=excluded.days_blocked,snapshot_count=excluded.snapshot_count,blocked_codes=excluded.blocked_codes,
        holdstopreasons=excluded.holdstopreasons,hold_reason_categories=excluded.hold_reason_categories,
        gdd_base_50_to_release=excluded.gdd_base_50_to_release,source_snapshot_ids=excluded.source_snapshot_ids,
        source_file_ids=excluded.source_file_ids,source_file_names=excluded.source_file_names,
        snapshot=excluded.snapshot,updated_at=excluded.updated_at where target.episode_release_date is null;
    get diagnostics affected=row_count;
    return affected;
end $$;

create function private.advance_hold_31203(started date,until_date date)
returns table(snapshot_rows integer,itemcode_cycles integer)
language plpgsql set search_path='' as $$
begin
    if started>until_date then raise exception 'Inverted date interval'; end if;
    if private.stage_hold_files_31203(until_date)=0 then
        drop table pg_temp.hold_incoming restrict;
        return query select 0,0;
        return;
    end if;
    perform private.stage_hold_intervals_31203();
    perform private.stage_hold_episodes_31203();
    itemcode_cycles:=private.apply_hold_episodes_31203();
    insert into private.hold_clock_31203
    select r,fid,stamp,seq,d,count(item)::int from pg_temp.hold_incoming left join pg_temp.hold_items using(r)
    group by r,fid,stamp,seq,d;
    insert into private.hold_coverage_31203 as cov
    select item,count(*)::int,min(d),max(d) from pg_temp.hold_items join pg_temp.hold_incoming using(r) group by item
    on conflict(itemcode) do update set rows_file_count=cov.rows_file_count+excluded.rows_file_count,
        row_history_last_file_date=excluded.row_history_last_file_date;
    select count(*)::int into snapshot_rows from pg_temp.hold_items;
    drop table pg_temp.hold_groups,pg_temp.hold_items,pg_temp.hold_rows,pg_temp.hold_spans,
        pg_temp.hold_changes,pg_temp.hold_incoming restrict;
    return next;
end $$;
revoke all on function private.stage_hold_files_31203(date),private.stage_hold_intervals_31203(),
    private.stage_hold_episodes_31203(),private.apply_hold_episodes_31203(),private.hold_gdd_31203(date,date),
    private.advance_hold_31203(date,date) from public,anon,authenticated;

commit;
