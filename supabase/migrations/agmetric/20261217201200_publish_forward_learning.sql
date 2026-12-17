begin;
set local lock_timeout='5s';
set local statement_timeout='240s';
create view private.current_hold_31203 with(security_invoker=true) as
  with current_base as (
    select
      nullif(trim(itemcode), '') as itemcode,
      nullif(trim(commonname), '') as commonname,
      nullif(trim(genusname), '') as genus,
      nullif(trim(contsize), '') as contsize,
      upper(nullif(trim(coalesce(holdstopcode, '')), '')) as holdstopcode,
      nullif(trim(holdstopreason), '') as holdstopreason,
      unique_id
    from public.ph_master_inventory
    where nullif(trim(itemcode), '') is not null
  ),
  current_status as (
    select
      itemcode,
      (array_agg(commonname order by unique_id) filter (where commonname is not null))[1] as commonname,
      (array_agg(genus order by unique_id) filter (where genus is not null))[1] as genus,
      (array_agg(contsize order by unique_id) filter (where contsize is not null))[1] as contsize,
      count(*)::integer as current_rows,
      count(*) filter (where holdstopcode in ('H', 'S'))::integer as current_blocked_rows,
      count(*) filter (where holdstopcode = 'H')::integer as current_h_rows,
      count(*) filter (where holdstopcode = 'S')::integer as current_s_rows,
      (count(*) filter (where holdstopcode in ('H', 'S')) > 0) as current_is_blocked,
      case
        when count(*) filter (where holdstopcode = 'S') > 0 then 'S'
        when count(*) filter (where holdstopcode = 'H') > 0 then 'H'
        else null
      end as current_blocked_code,
      (array_agg(holdstopreason order by unique_id) filter (where holdstopcode in ('H', 'S') and holdstopreason is not null))[1] as current_holdstopreason,
      coalesce(array_agg(distinct holdstopreason) filter (where holdstopcode in ('H', 'S') and holdstopreason is not null), '{}'::text[]) as current_holdstopreasons
    from current_base
    group by itemcode
) select * from current_status;

create view private.hold_stats_31203 with(security_invoker=true) as
    select
      itemcode,
      count(*)::integer as total_cycle_count,
      count(*) filter (where episode_release_date is not null)::integer as released_cycle_count,
      count(*) filter (where episode_release_date is null)::integer as open_cycle_count,
      min(episode_start_date) as first_episode_start_date,
      max(episode_start_date) as last_episode_start_date,
      max(episode_release_date) as last_release_date,
      round(avg(days_blocked) filter (where episode_release_date is not null and days_blocked is not null), 2) as avg_days_to_release,
      round((percentile_cont(0.5) within group (order by days_blocked) filter (where episode_release_date is not null and days_blocked is not null))::numeric, 2) as median_days_to_release,
      round(avg(gdd_base_50_to_release) filter (where episode_release_date is not null and gdd_base_50_to_release is not null), 3) as avg_gdd_base_50_to_release,
      round((percentile_cont(0.5) within group (order by gdd_base_50_to_release) filter (where episode_release_date is not null and gdd_base_50_to_release is not null))::numeric, 3) as median_gdd_base_50_to_release,
      (array_agg(episode_start_date order by episode_start_date desc, episode_number desc) filter (where episode_release_date is null))[1] as open_episode_start_date,
      (array_agg(start_file_name order by episode_start_date desc, episode_number desc) filter (where episode_release_date is null))[1] as open_episode_file_name,
      (array_agg(holdstopreason order by episode_start_date desc, episode_number desc) filter (where episode_release_date is null and holdstopreason is not null))[1] as open_episode_reason,
      (array_agg(hold_reason_category order by episode_start_date desc, episode_number desc) filter (where hold_reason_category is not null))[1] as primary_reason_category
    from public.ph_hold_stop_itemcode_cycles
    where nullif(trim(itemcode), '') is not null group by itemcode;

create or replace function public.ph_refresh_hold_stop_itemcode_summaries() returns integer
language plpgsql security definer set search_path='pg_catalog','extensions' as $$
declare refreshed integer;
begin
    perform pg_advisory_xact_lock(hashtext('hold:31203'));
    delete from public.ph_hold_stop_itemcode_summaries;
    with totals as (
        select min(logical_date) first_date,max(logical_date) last_date,count(*)::int n
        from public.prod_ph_history_ingest_files where status='MOVED' and report_type='DRIVE_AROUND'
    ), profiles as (
        select itemcode,count(*)::int n,sum(sample_count)::int samples
        from public.ph_hold_learning_profiles where nullif(trim(itemcode),'') is not null group by itemcode
    ), items as (
        select itemcode from private.current_hold_31203 union select itemcode from private.hold_stats_31203
        union select itemcode from private.hold_coverage_31203 union select itemcode from profiles
    ), latest as (
        select distinct on(itemcode) itemcode,commonname,genus,contsize
        from public.ph_hold_stop_itemcode_cycles order by itemcode,episode_number desc
    )
    insert into public.ph_hold_stop_itemcode_summaries(
        unique_id,itemcode,commonname,genus,contsize,current_rows,current_blocked_rows,current_h_rows,
        current_s_rows,current_is_blocked,current_blocked_code,current_holdstopreason,current_holdstopreasons,
        current_reason_category,total_cycle_count,released_cycle_count,open_cycle_count,hold_sample_count,
        profile_count,first_episode_start_date,last_episode_start_date,last_release_date,open_episode_start_date,
        open_episode_file_name,open_episode_reason,primary_reason_category,avg_days_to_release,median_days_to_release,
        avg_gdd_base_50_to_release,median_gdd_base_50_to_release,history_first_file_date,history_last_file_date,
        history_file_count,parsed_history_first_file_date,parsed_history_last_file_date,parsed_history_file_count,
        rows_file_count,row_history_first_file_date,row_history_last_file_date,updated_at,snapshot)
    select 'hold_stop_itemcode_summary_'||encode(digest(i.itemcode,'sha256'),'hex'),i.itemcode,
        coalesce(cs.commonname,l.commonname),coalesce(cs.genus,l.genus),coalesce(cs.contsize,l.contsize),
        coalesce(current_rows,0),coalesce(current_blocked_rows,0),coalesce(current_h_rows,0),coalesce(current_s_rows,0),
        coalesce(current_is_blocked,false),current_blocked_code,current_holdstopreason,coalesce(current_holdstopreasons,'{}'),
        case when current_is_blocked then public.v2_classify_hold_reason(current_holdstopreason) end,
        coalesce(total_cycle_count,0),coalesce(released_cycle_count,0),coalesce(open_cycle_count,0),
        coalesce(p.samples,0),coalesce(p.n,0),first_episode_start_date,last_episode_start_date,last_release_date,
        open_episode_start_date,open_episode_file_name,open_episode_reason,primary_reason_category,avg_days_to_release,
        median_days_to_release,avg_gdd_base_50_to_release,median_gdd_base_50_to_release,
        t.first_date,t.last_date,t.n,t.first_date,t.last_date,t.n,coalesce(rows_file_count,0),
        row_history_first_file_date,row_history_last_file_date,now(),
        jsonb_build_object('source','ph_refresh_hold_stop_itemcode_summaries','current_status_source','ph_master_inventory',
            'cycle_source','ph_hold_stop_itemcode_cycles','history_file_count',t.n,'parsed_history_file_count',t.n,
            'rows_file_count',coalesce(rows_file_count,0))
    from items i left join private.current_hold_31203 cs using(itemcode) left join latest l using(itemcode)
    left join private.hold_stats_31203 using(itemcode) left join profiles p using(itemcode)
    left join private.hold_coverage_31203 using(itemcode) cross join totals t;
    get diagnostics refreshed=row_count;
    return refreshed;
end $$;
revoke all on function public.ph_refresh_hold_stop_itemcode_summaries() from public,anon,authenticated;
grant execute on function public.ph_refresh_hold_stop_itemcode_summaries() to service_role;


create function private.publish_forward_events_31203()
returns integer language plpgsql set search_path='pg_catalog','extensions' as $$
declare event_count integer;
begin
  insert into public.ph_hold_learning_events (
    unique_id, source_table, source_unique_id, import_file_name, hold_started_on, hold_detected_at,
    itemcode, commonname, genus, contsize, locationcode, lotcode, season, blockalpha, salesyear,
    holdstopcode, holdstopreason, holdstopbegindate_raw, hold_reason_category, weather_station_key,
    gdd_base_50_7d, gdd_base_50_14d, gdd_base_50_30d, gdd_base_50_season,
    chill_hours_7d, chill_hours_14d, chill_hours_30d, chill_hours_season,
    precipitation_in_7d, precipitation_in_14d, precipitation_in_30d,
    avg_temperature_f_7d, avg_temperature_f_14d, avg_temperature_f_30d,
    weather_features_refreshed_at, released_on, gdd_base_50_to_release, hold_days, created_at, updated_at
  )
  select
    'hold_event_itemcode_cycle_' || encode(digest(c.unique_id, 'sha256'), 'hex'),
    'ph_hold_stop_itemcode_cycles', c.unique_id, c.start_file_name, c.episode_start_date, now(),
    c.itemcode, c.commonname, c.genus, c.contsize, null::text, null::text, null::text, null::text, null::text,
    c.blocked_code, c.holdstopreason, null::text, coalesce(c.hold_reason_category, 'unknown'), 'park_hill_ok',
    weather.gdd_7, weather.gdd_14, weather.gdd_30, weather.gdd_season,
    null::numeric, null::numeric, null::numeric, null::numeric,
    weather.precip_7, weather.precip_14, weather.precip_30,
    weather.avg_temp_7, weather.avg_temp_14, weather.avg_temp_30,
    now(), c.episode_release_date, c.gdd_base_50_to_release, c.days_blocked, now(), now()
  from pg_temp.hold_changed c
  left join lateral (
    select
      coalesce(round((sum(coalesce(d.daily_gdd_base_50, greatest(((coalesce(d.temperature_high_f,0)+coalesce(d.temperature_low_f,0))/2)-50,0))) filter (where d.date >= c.episode_start_date - 6 and d.date <= c.episode_start_date))::numeric, 3), 0) as gdd_7,
      coalesce(round((sum(coalesce(d.daily_gdd_base_50, greatest(((coalesce(d.temperature_high_f,0)+coalesce(d.temperature_low_f,0))/2)-50,0))) filter (where d.date >= c.episode_start_date - 13 and d.date <= c.episode_start_date))::numeric, 3), 0) as gdd_14,
      coalesce(round((sum(coalesce(d.daily_gdd_base_50, greatest(((coalesce(d.temperature_high_f,0)+coalesce(d.temperature_low_f,0))/2)-50,0))) filter (where d.date >= c.episode_start_date - 29 and d.date <= c.episode_start_date))::numeric, 3), 0) as gdd_30,
      coalesce(round((sum(coalesce(d.daily_gdd_base_50, greatest(((coalesce(d.temperature_high_f,0)+coalesce(d.temperature_low_f,0))/2)-50,0))) filter (where d.date >= make_date(extract(year from c.episode_start_date)::integer,1,1) and d.date <= c.episode_start_date))::numeric, 3), 0) as gdd_season,
      coalesce(round((sum(coalesce(d.precipitation_in,0)) filter (where d.date >= c.episode_start_date - 6 and d.date <= c.episode_start_date))::numeric, 3), 0) as precip_7,
      coalesce(round((sum(coalesce(d.precipitation_in,0)) filter (where d.date >= c.episode_start_date - 13 and d.date <= c.episode_start_date))::numeric, 3), 0) as precip_14,
      coalesce(round((sum(coalesce(d.precipitation_in,0)) filter (where d.date >= c.episode_start_date - 29 and d.date <= c.episode_start_date))::numeric, 3), 0) as precip_30,
      round((avg(((d.temperature_high_f + d.temperature_low_f) / 2)) filter (where d.date >= c.episode_start_date - 6 and d.date <= c.episode_start_date))::numeric, 2) as avg_temp_7,
      round((avg(((d.temperature_high_f + d.temperature_low_f) / 2)) filter (where d.date >= c.episode_start_date - 13 and d.date <= c.episode_start_date))::numeric, 2) as avg_temp_14,
      round((avg(((d.temperature_high_f + d.temperature_low_f) / 2)) filter (where d.date >= c.episode_start_date - 29 and d.date <= c.episode_start_date))::numeric, 2) as avg_temp_30
    from public.ph_weather_daily d
    where d.station_key = 'park_hill_ok' and d.date >= make_date(extract(year from c.episode_start_date)::integer,1,1) and d.date <= c.episode_start_date
  ) weather on true
  on conflict(unique_id) do update set released_on=excluded.released_on,
    gdd_base_50_to_release=excluded.gdd_base_50_to_release,hold_days=excluded.hold_days,updated_at=excluded.updated_at;
    get diagnostics event_count=row_count;
    return event_count;
end $$;

create function private.publish_forward_releases_31203()
returns integer language plpgsql set search_path='pg_catalog','extensions' as $$
declare release_count integer;
begin
  insert into public.ph_hold_release_cycles (
    unique_id, item_key, itemcode, commonname, genus, contsize, locationcode, lotcode, season,
    blockalpha, salesyear, holdstopcode, holdstopreason, hold_reason_category, hold_started_on,
    hold_released_on, hold_days, gdd_base_50_to_release, start_file_id, start_file_name,
    release_file_id, release_file_name, source_file_ids, source_file_names, episode_number,
    cycle_source, snapshot, created_at, updated_at
  )
  select
    'hold_cycle_itemcode_' || encode(digest(c.unique_id, 'sha256'), 'hex'),
    c.itemcode, c.itemcode, c.commonname, c.genus, c.contsize, null::text, null::text, null::text,
    null::text, null::text, c.blocked_code, c.holdstopreason, c.hold_reason_category,
    c.episode_start_date, c.episode_release_date, c.days_blocked, c.gdd_base_50_to_release,
    c.start_file_id, c.start_file_name, c.release_file_id, c.release_file_name,
    c.source_file_ids, c.source_file_names, c.episode_number, 'ph_hold_stop_itemcode_cycles',
    c.snapshot, now(), now()
  from pg_temp.hold_changed c
  where c.episode_release_date is not null;
    get diagnostics release_count=row_count;
    return release_count;
end $$;

create or replace function public.v2_refresh_hold_stop_itemcode_episode_learning(
    p_start_date date default null,p_end_date date default null,p_weather_refresh_limit integer default 5000)
returns table(snapshot_rows integer,itemcode_cycles integer,hold_events_upserted integer,
    release_cycles_upserted integer,profiles_refreshed integer)
language plpgsql security definer set search_path='' as $$
declare
    prev integer;
begin
    perform pg_advisory_xact_lock(hashtext('hold:31203'));
    select max(file_rank) into prev from private.hold_clock_31203;
    select a.snapshot_rows,a.itemcode_cycles into snapshot_rows,itemcode_cycles
        from private.advance_hold_31203(p_start_date,p_end_date) a;
    hold_events_upserted:=0;
    release_cycles_upserted:=0;
    profiles_refreshed:=0;
    if itemcode_cycles>0 then
        create temporary table hold_changed on commit drop as
        select * from public.ph_hold_stop_itemcode_cycles
        where start_file_rank>prev or release_file_rank>prev or (episode_release_date is null
            and source_file_ids[snapshot_count] in (select file_id from private.hold_clock_31203 where file_rank>prev));
        if (select count(*) from pg_temp.hold_changed)<>itemcode_cycles then
            raise exception 'Forward episode lineage incomplete';
        end if;
        hold_events_upserted:=private.publish_forward_events_31203();
        release_cycles_upserted:=private.publish_forward_releases_31203();
        profiles_refreshed:=public.v2_refresh_hold_learning_profiles();
        drop table pg_temp.hold_changed restrict;
    end if;
    if snapshot_rows>0 then
        perform public.ph_refresh_hold_stop_itemcode_summaries();
    end if;
    return next;
end $$;

create or replace function public.ph_refresh_hold_stop_itemcode_cycles_fast(
    p_start_date date default null,p_end_date date default null)
returns table(snapshot_rows integer,itemcode_cycles integer)
language sql security definer set search_path='' as $$
    select snapshot_rows,itemcode_cycles from public.v2_refresh_hold_stop_itemcode_episode_learning(p_start_date,p_end_date)
$$;
revoke all on function private.publish_forward_events_31203(),private.publish_forward_releases_31203(),
    public.v2_refresh_hold_stop_itemcode_episode_learning(date,date,integer),
    public.ph_refresh_hold_stop_itemcode_cycles_fast(date,date) from public,anon,authenticated;
grant execute on function public.v2_refresh_hold_stop_itemcode_episode_learning(date,date,integer),
    public.ph_refresh_hold_stop_itemcode_cycles_fast(date,date) to service_role;

CREATE OR REPLACE FUNCTION public.ph_prepare_hold_learning_refresh_chunked(p_job_name text DEFAULT 'drivearound_history_learning_refresh_20260810'::text)
 RETURNS TABLE(itemcode_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_job_name text := coalesce(nullif(trim(p_job_name), ''), 'drivearound_history_learning_refresh_20260810');
  v_count integer := 0;
begin

  delete from public.ph_hold_learning_refresh_itemcodes where job_name = v_job_name;

  insert into public.ph_hold_learning_refresh_itemcodes (job_name, itemcode)
  select v_job_name, itemcode
  from (
    select distinct nullif(trim(itemcode), '') as itemcode
    from public.ph_hold_stop_itemcode_summaries
    union
    select distinct nullif(trim(itemcode), '') as itemcode
    from public.ph_master_inventory
  ) src
  where itemcode is not null
  on conflict (job_name, itemcode) do nothing;

  get diagnostics v_count = row_count;

  insert into public.ph_hold_learning_refresh_jobs (job_name, status, started_at, finished_at, updated_at)
  values (v_job_name, 'running_chunked', now(), null, now())
  on conflict (job_name) do update set
    status = 'running_chunked',
    started_at = coalesce(public.ph_hold_learning_refresh_jobs.started_at, now()),
    finished_at = null,
    hold_events_upserted = null,
    release_cycles_upserted = null,
    error_message = null,
    updated_at = now();

  itemcode_count := v_count;
  return next;
end;
$function$
;
create or replace function public.ph_refresh_hold_learning_itemcode_batch(
    p_job_name text default 'drivearound_history_learning_refresh_20260810',p_batch_size integer default 50)
returns table(processed_itemcodes integer,remaining_itemcodes integer,snapshot_rows integer,cycle_rows integer,finished boolean)
language plpgsql security definer set search_path='' as $$
declare
    job text:=coalesce(nullif(trim(p_job_name),''),'drivearound_history_learning_refresh_20260810');
    stage text;
begin
    perform pg_advisory_xact_lock(hashtext('hold:31203'));
    select status into stage from public.ph_hold_learning_refresh_jobs where job_name=job;
    if stage is null then perform public.ph_prepare_hold_learning_refresh_chunked(job); end if;
    if stage in ('ready_summary','summarizing','succeeded') then
        return query select 0,0,coalesce(hold_events_upserted,0)::int,coalesce(release_cycles_upserted,0)::int,true
        from public.ph_hold_learning_refresh_jobs where job_name=job;
        return;
    end if;
    select a.snapshot_rows,a.itemcode_cycles into snapshot_rows,cycle_rows
        from public.ph_refresh_hold_stop_itemcode_cycles_fast() a;
    with batch as (
        select itemcode from public.ph_hold_learning_refresh_itemcodes
        where job_name=job and processed_at is null order by itemcode limit greatest(1,least(p_batch_size,250))
    )
    update public.ph_hold_learning_refresh_itemcodes t set processed_at=now(),
        snapshot_rows=coalesce(s.rows_file_count,0),cycle_rows=coalesce(s.total_cycle_count,0)
    from batch b left join public.ph_hold_stop_itemcode_summaries s using(itemcode)
    where t.job_name=job and t.itemcode=b.itemcode;
    get diagnostics processed_itemcodes=row_count;
    select count(*) into remaining_itemcodes from public.ph_hold_learning_refresh_itemcodes
        where job_name=job and processed_at is null;
    finished:=remaining_itemcodes=0;
    update public.ph_hold_learning_refresh_jobs set status=case when finished then 'ready_summary' else 'running_chunked' end,
        hold_events_upserted=coalesce(hold_events_upserted,0)+snapshot_rows,
        release_cycles_upserted=coalesce(release_cycles_upserted,0)+cycle_rows,updated_at=now() where job_name=job;
    return next;
end $$;

create or replace function public.ph_refresh_hold_learning_summary_batch(
    p_job_name text default 'drivearound_history_learning_refresh_20260810',p_batch_size integer default 500)
returns table(processed_itemcodes integer,remaining_itemcodes integer,inserted_summaries integer,finished boolean)
language plpgsql security definer set search_path='' as $$
declare
    job text:=coalesce(nullif(trim(p_job_name),''),'drivearound_history_learning_refresh_20260810');
    stage text;
begin
    perform pg_advisory_xact_lock(hashtext('hold:31203'));
    select status into stage from public.ph_hold_learning_refresh_jobs where job_name=job;
    select count(*) into inserted_summaries from public.ph_hold_stop_itemcode_summaries;
    if stage is null or stage not in ('ready_summary','summarizing') then
        return query select 0,0,inserted_summaries,coalesce(stage='succeeded',false);
        return;
    end if;
    if stage='ready_summary' then inserted_summaries:=public.ph_refresh_hold_stop_itemcode_summaries(); end if;
    update public.ph_hold_learning_refresh_itemcodes set summary_processed_at=now()
    where job_name=job and itemcode in (
        select itemcode from public.ph_hold_learning_refresh_itemcodes
        where job_name=job and summary_processed_at is null order by itemcode limit greatest(1,least(p_batch_size,1000)));
    get diagnostics processed_itemcodes=row_count;
    select count(*) into remaining_itemcodes from public.ph_hold_learning_refresh_itemcodes
        where job_name=job and summary_processed_at is null;
    finished:=remaining_itemcodes=0;
    update public.ph_hold_learning_refresh_jobs set status=case when finished then 'succeeded' else 'summarizing' end,
        finished_at=case when finished then now() end,updated_at=now() where job_name=job;
    return next;
end $$;
revoke all on function public.ph_prepare_hold_learning_refresh_chunked(text),
    public.ph_refresh_hold_learning_itemcode_batch(text,integer),public.ph_refresh_hold_learning_summary_batch(text,integer)
    from public,anon,authenticated;
grant execute on function public.ph_prepare_hold_learning_refresh_chunked(text),
    public.ph_refresh_hold_learning_itemcode_batch(text,integer),public.ph_refresh_hold_learning_summary_batch(text,integer)
    to service_role;
do $$
declare result record;
begin
    select * into result from public.v2_refresh_hold_stop_itemcode_episode_learning(null,'2026-12-17',5000);
    if result.snapshot_rows<>735446 or
        (select count(*) from public.ph_hold_stop_itemcode_cycles)<>18021 or
        (select md5(string_agg(md5(to_jsonb(b)::text),'' order by unique_id)) from private.hold_baseline_31203 b)
            is distinct from 'f401b41099ef523818587c961936a695' or
        (select md5(string_agg(k.row_key||h.row_hash,'' order by k.row_key)) from private.hold_key_31203 k
            join public.prod_ph_drive_around_history h on h.id=k.event_id and h.row_key=k.row_key)
            is distinct from '777dc3c5c55c9d38efacc221bff6f995' then
        raise exception 'Forward refresh failed closing receipt';
    end if;
    if exists(select from private.hold_baseline_31203 b left join public.ph_hold_stop_itemcode_cycles c using(unique_id)
        where c.unique_id is null or (b.episode_release_date is not null and to_jsonb(c)<>to_jsonb(b))
           or c.source_file_ids[1:b.snapshot_count] is distinct from b.source_file_ids) then
        raise exception 'Lost baseline provenance';
    end if;
end $$;
commit;
