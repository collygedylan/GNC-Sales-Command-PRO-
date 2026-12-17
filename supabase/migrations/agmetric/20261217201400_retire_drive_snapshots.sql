begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
select pg_advisory_xact_lock(hashtext('agdata-erp-soc-history-v3046'));

do $$
begin
    if exists(select from private.erp_drive_archive_jobs_v3048 where archived_at is null)
        or (select count(*) from private.drive_repair_scope_31203 s
            join private.drive_mode_projection_receipts_v3039 r using(file_id)
            where s.source_rows=r.row_count
              and private.drive_mode_projection_matches_source_v3039(s.file_id,r.report_date,r.row_count))<>8 then
        raise exception 'Drive projection verification failed';
    end if;
    if (select count(*) from private.hold_baseline_31203)<>16946
        or (select count(*) from private.hold_key_31203)<>8658 then
        raise exception 'Learning cutover incomplete';
    end if;
    if not exists(select from cron.job where jobid=64 and jobname='agdata-erp-drive-archive-v3048'
        and command='set statement_timeout = ''20s''; select private.drain_erp_drive_archive_v3048();')
        or not exists(select from cron.job where jobid=60 and jobname='agdata_history_delta_queue_v3039'
        and command='select private.process_history_delta_queue_v3039();' and not active) then
        raise exception 'Cron ownership changed';
    end if;
    if cron.unschedule(64::bigint) is not true or cron.unschedule(60::bigint) is not true then
        raise exception 'Legacy schedules still installed';
    end if;
end $$;

create or replace function private.run_historical_state_dedup_v2366() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
    if current_setting('application_name',true)='pg_cron' and
        (exists(select from private.erp_sync_jobs where active)
        or not pg_try_advisory_xact_lock(hashtext('agdata_erp_sync_tick'))) then
        return jsonb_build_object('ok',true,'deferred',true,'reason','operational_sync_active');
    end if;
    return jsonb_build_object('compact',private.compact_history_states_v2366(),
        'raw',jsonb_build_object('status','retired'));
end $$;

drop trigger history_delta_completed_file_v3039 on public.ph_drive_around_report_files restrict;
drop trigger history_delta_hold_capture_v3039 on public.ph_hold_stop_itemcode_snapshots restrict;
drop trigger zz_history_delta_hold_replay_v3039 on public.ph_hold_stop_itemcode_snapshots restrict;
drop trigger trg_ph_history_dimensions_insert on public.ph_drive_around_report_rows restrict;
drop trigger trg_ph_history_dimensions_update on public.ph_drive_around_report_rows restrict;
drop trigger history_delta_drive_capture_v3039 on public.ph_drive_around_report_rows restrict;
drop trigger zz_history_delta_drive_replay_v3039 on public.ph_drive_around_report_rows restrict;
drop trigger trg_v2_drive_around_report_rows_classify_hold_reason on public.ph_drive_around_report_rows restrict;
drop trigger app_dataset_revision_deleted on public.ph_drive_around_report_rows restrict;
drop trigger app_dataset_revision_inserted on public.ph_drive_around_report_rows restrict;
drop trigger app_dataset_revision_truncated on public.ph_drive_around_report_rows restrict;
drop trigger app_dataset_revision_updated on public.ph_drive_around_report_rows restrict;
drop trigger trg_touch_v2_drive_around_report_rows_updated_at on public.ph_drive_around_report_rows restrict;
drop view public.ph_drive_around_report_rows_snapshot_v3039 restrict;
drop view public.ph_hold_stop_itemcode_snapshots_snapshot_v3039 restrict;
drop view public.ph_history_state_coverage_v3039 restrict;

-- Preserve the exact ordered wire columns without exposing canonical history tables to browser roles.
do $$
declare fields text;
begin
    select string_agg(format('%I %s',attname,format_type(atttypid,atttypmod)),',' order by attnum)
    into fields from pg_attribute where attrelid='public.ph_drive_around_report_rows'::regclass
        and attnum>0 and not attisdropped;
    execute 'create type private.drive_row_31203 as ('||fields||')';
end $$;

create function private.drive_observations_31203(code text)
returns setof private.drive_row_31203 language plpgsql stable security definer set search_path='' as $$
begin
    if private.is_service_role_request() is not true and (private.current_active_profile()).id is null then
        raise exception using errcode='42501',message='Active profile required';
    end if;
    return query
    with events as (
        select h.*,lead((h.file_date,h.file_seq::integer)) over(partition by h.row_key order by h.file_date,h.file_seq,h.id) next_file
        from public.prod_ph_drive_around_history h where h.itemcode=code
    ), intervals as (
        select e.id,f.drive_file_id file_id,f.file_name,f.logical_date d,f.file_date stamp
        from events e join public.prod_ph_history_ingest_files f on (f.file_date,f.file_seq)>=(e.file_date,e.file_seq)
            and (e.next_file is null or (f.file_date,f.file_seq::int)<e.next_file)
        where e.change_type<>'REMOVED' and f.report_type='DRIVE_AROUND' and f.status='MOVED'
            and (f.logical_date>date '2026-09-04' or f.drive_file_id='1264NcYA0ELXGTcKdwZkPlc-GO8bAwA9R')
        union all
        select e.id,e.drive_file_id,e.file_name,(e.file_date at time zone 'America/Chicago')::date,e.file_date
        from events e where e.file_date<'2026-09-04 05:00+00' and e.change_type<>'REMOVED'
    )
    select

        (md5(f.file_id||'|'||h.row_key))::text as unique_id, (f.file_id)::text as file_id, (f.file_name)::text as file_name, (f.d)::date as report_date,
        (null)::integer as row_number, (lower(btrim(h.itemcode)))::text as item_key, (h.itemcode)::text as itemcode, (h.commonname)::text as commonname,
        (h.genusname)::text as genus, (h.contsize)::text as contsize, (h.locationcode)::text as locationcode, (h.lotcode)::text as lotcode,
        (h.season)::text as season, (h.blockalpha)::text as blockalpha, (h.saleyear)::text as salesyear, (h.ptravailable)::numeric as ptravailable,
        (h.holdstopcode)::text as holdstopcode, (h.holdstopreason)::text as holdstopreason, (h.holdstopbegindate)::text as holdstopbegindate_raw, (public.v2_classify_hold_reason(h.holdstopreason))::text as hold_reason_category,
        (h.row_hash)::text as row_hash, (h.file_date)::timestamp with time zone as created_at, (f.stamp)::timestamp with time zone as updated_at, (h.warehouseid)::text as warehousei,
        (h.plantgroupcode)::text as plantgroupcode, (h.qualitycode)::text as qualitycode, (h.source)::text as source, (h.desigitem)::text as desigitem,
        (h.desigcust)::text as desigcust, (h.desigloc)::text as desigloc, (h.priority)::text as priority, (h.ptronhand)::text as ptronhand,
        (h.ptrreviewed)::text as ptrreviewed, (h.holdstopbegindate)::text as holdstopbegindate, (h.hsreasonbegin)::text as hsreasonbegin, (h.seasonsupply)::text as season_supply,
        (h.seasonoh)::text as season_oh, (h.seasondemand)::text as season_demand, (h.slts)::text as s_lts, (h.oversellpercentage)::text as oversellpercentage,
        (h.itemspec)::text as itemspec, (h.locationnote)::text as locationnote, (h.locationnotedate)::text as locationnotedate, (h.suspend)::text as suspend,
        (h.suspendto)::text as suspendto, (h.specialpuller)::text as specialpuller, (h.pulltagnote1)::text as pulltagnote1, (h.pulltagnote2)::text as pulltagnote2,
        (h.fieldtagcolor)::text as fieldtagcolor, (h.salesnote)::text as salesnote, (h.inventorynote)::text as inventorynote, (h.locationptn1)::text as locationptn1,
        (h.locationptn2)::text as locationptn2, (h.prisetby)::text as prisetby, (h.priupdated)::text as priupdated, (h.bypassloc)::text as bypassloc,
        (h.largeptrqty)::text as largeptrqty, (h.maxorderquantity)::text as maxorderquantity, (h.lochold)::text as lochold, (h.listprice)::text as listprice,
        (h.extptronhand)::text as ext_ptronhand, (h.varietycode)::text as varietycode, (h.genusname)::text as genusname, (h.botanicalname)::text as botanicalname,
        (h.reversecommon)::text as reversecommon, (h.sortnamevariety)::text as sortnamevariety, (h.containersort)::text as containersort, (h.saleyear)::text as saleyear,
        (h.blocknumber)::text as blocknumber, (h.bay)::text as bay, (h.pullerresponsibility)::text as pullerresponsibility, (h.grower)::text as grower,
        (h.silts)::text as si_lts, (h.alts)::text as a_lts, (h.ailts)::text as ai_lts, (h.seasonavailable)::text as season_available,
        (h.holdstopenddate)::text as holdstopenddate, (coalesce(h.salesnote_2,h.salesnote2))::text as salesnote_1, (h.fnsalesnote)::text as fnsalesnote, (h.warehousename)::text as warehousename,
        (h.mcstatus)::text as mcstatus, (h.hz)::text as hz, (h.intercopo)::text as intercopo, (h.insurancegroup)::text as insurancegroup,
        (h.brand)::text as brand, (h.printedcontainercode)::text as printedcontainercode, (h.salesnotebegindate)::text as salesnotebegindate, (h.equivunit)::text as equiv_unit,
        (h.extequivunit)::text as ext_equiv_unit, (1)::smallint as source_schema_version, (h.row_hash)::text as row_state_hash, (h.file_date)::timestamp with time zone as first_seen_at,
        (f.stamp)::timestamp with time zone as last_seen_at, (h.drive_file_id)::text as first_file_id, (f.file_id)::text as last_file_id, (h.file_name)::text as first_file_name,
        (f.file_name)::text as last_file_name, (f.d)::date as last_report_date, (1)::integer as seen_count
    from intervals f join events h using(id)
    union all
    select p.* from private.hold_baseline_31203 b cross join lateral (
        values ('start',b.episode_start_date,b.start_file_id,b.start_file_name,b.blocked_code,b.holdstopreason),
               ('release',b.episode_release_date,b.release_file_id,b.release_file_name,null,null)
    ) e(kind,d,fid,fn,blocked,reason)
    cross join lateral jsonb_populate_record(null::private.drive_row_31203,jsonb_build_object(
         'unique_id',b.unique_id||':'||e.kind,'itemcode',b.itemcode,'commonname',b.commonname,'genus',b.genus,
         'contsize',b.contsize,'report_date',e.d,'file_id',e.fid,'file_name',e.fn,'holdstopcode',e.blocked,
         'holdstopreason',e.reason,'hold_reason_category',case when e.blocked is not null then b.hold_reason_category end,
         'seen_count',1)) p where b.itemcode=code and e.d<date '2026-01-01';
end $$;
revoke all on function private.drive_observations_31203(text) from public,anon;
grant execute on function private.drive_observations_31203(text) to authenticated,service_role;

create view public.ph_drive_around_report_rows_snapshot_v3039 with(security_invoker=true) as
select 
    h.unique_id,h.file_id,h.file_name,h.report_date,h.row_number,
    h.item_key,s.itemcode,h.commonname,h.genus,h.contsize,
    h.locationcode,h.lotcode,h.season,h.blockalpha,h.salesyear,
    h.ptravailable,h.holdstopcode,h.holdstopreason,h.holdstopbegindate_raw,h.hold_reason_category,
    h.row_hash,h.created_at,h.updated_at,h.warehousei,h.plantgroupcode,
    h.qualitycode,h.source,h.desigitem,h.desigcust,h.desigloc,
    h.priority,h.ptronhand,h.ptrreviewed,h.holdstopbegindate,h.hsreasonbegin,
    h.season_supply,h.season_oh,h.season_demand,h.s_lts,h.oversellpercentage,
    h.itemspec,h.locationnote,h.locationnotedate,h.suspend,h.suspendto,
    h.specialpuller,h.pulltagnote1,h.pulltagnote2,h.fieldtagcolor,h.salesnote,
    h.inventorynote,h.locationptn1,h.locationptn2,h.prisetby,h.priupdated,
    h.bypassloc,h.largeptrqty,h.maxorderquantity,h.lochold,h.listprice,
    h.ext_ptronhand,h.varietycode,h.genusname,h.botanicalname,h.reversecommon,
    h.sortnamevariety,h.containersort,h.saleyear,h.blocknumber,h.bay,
    h.pullerresponsibility,h.grower,h.si_lts,h.a_lts,h.ai_lts,
    h.season_available,h.holdstopenddate,h.salesnote_1,h.fnsalesnote,h.warehousename,
    h.mcstatus,h.hz,h.intercopo,h.insurancegroup,h.brand,
    h.printedcontainercode,h.salesnotebegindate,h.equiv_unit,h.ext_equiv_unit,h.source_schema_version,
    h.row_state_hash,h.first_seen_at,h.last_seen_at,h.first_file_id,h.last_file_id,
    h.first_file_name,h.last_file_name,h.last_report_date,h.seen_count
from public.ph_hold_stop_itemcode_summaries s cross join lateral private.drive_observations_31203(s.itemcode) h;
revoke all on public.ph_drive_around_report_rows_snapshot_v3039 from public,anon;
grant select on public.ph_drive_around_report_rows_snapshot_v3039 to authenticated,service_role;
drop function public.deduplicate_drive_around_report_rows_batch_v1(integer) restrict;
drop function private.assert_snapshot_archive_writable_v3039(regclass) restrict;
drop function private.capture_snapshot_archive_v3039(regclass,text) restrict;
drop function private.capture_snapshot_insert_v3039() restrict;
drop function private.compact_completed_snapshot_file_v3039(regclass,text,integer) restrict;
drop function private.compact_snapshot_item_v3039(regclass,text,boolean) restrict;
drop function private.completed_snapshot_predecessor_v3039(regclass,text) restrict;
drop function private.create_snapshot_read_view_v3039(regclass,text) restrict;
drop function private.delete_verified_snapshot_duplicates_v3039(regclass) restrict;
drop function private.drain_erp_drive_archive_v3048() restrict;
drop function private.enqueue_history_snapshot_file_v3039(regclass,text) restrict;
drop function private.fast_archive_drive_v2369(jsonb) restrict;
drop function private.freeze_erp_drive_archive_v3048(uuid,jsonb) restrict;
drop function private.historical_drive_file_page_v2367(text,integer,integer) restrict;
drop function private.merge_drive_around_report_state_v2366() restrict;
drop function private.process_history_delta_queue_v3039() restrict;
drop function private.queue_drive_snapshot_receipt_v3039() restrict;
drop function private.retired_snapshot_compactor_v3039(oid) restrict;
drop function private.rewire_snapshot_function_v3039(oid) restrict;
drop function private.rewrite_snapshot_reads_v3039(text,text,text) restrict;
drop function private.skip_archived_snapshot_replay_v3039() restrict;
drop function private.snapshot_business_state_v3039(jsonb) restrict;
drop function private.snapshot_delta_plan_v3039(regclass,text) restrict;
drop function private.snapshot_delta_reader_blockers_v3039(regclass) restrict;
drop function private.snapshot_delta_report_v3039(regclass,text) restrict;
drop function private.snapshot_entity_v3039(regclass,jsonb) restrict;
drop function private.snapshot_file_completion_v3039(regclass,text) restrict;
drop function private.snapshot_file_order_v3039() restrict;
drop function private.snapshot_file_receipt_status_v3039(text,integer) restrict;
drop function private.snapshot_function_contract_v3039(oid) restrict;
drop function private.snapshot_provenance_fields_v3039() restrict;
drop function private.snapshot_read_relation_v3039(regclass) restrict;
drop function private.snapshot_state_digest_v3039(jsonb) restrict;
drop function private.stage_completed_snapshot_file_v3039(regclass,text,text,integer) restrict;
drop function private.stage_snapshot_delta_item_v3039(regclass,text) restrict;
drop function private.write_snapshot_delta_coverage_v3039(regclass) restrict;
drop function private.drive_around_report_state_hash_v2366(public.ph_drive_around_report_rows) restrict;
drop table public.ph_drive_around_report_rows restrict;
drop table public.ph_hold_stop_itemcode_snapshots restrict;
drop table private.history_snapshot_coverage_v3039 restrict;
drop table private.history_snapshot_states_v3039 restrict;

drop function public.snapshot_coverage_visible_v3039(oid) restrict;
drop function public.snapshot_archive_policy_supported_v3039(oid) restrict;
notify pgrst,'reload schema';
commit;
