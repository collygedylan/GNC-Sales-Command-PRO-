-- Step 4C. Install the three scripts in order in one transaction.
set local lock_timeout='5s';
set local statement_timeout='120s';
set local search_path=public,extensions;
CREATE OR REPLACE FUNCTION private.publish_drive_evidence_to_soc_v23142()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  marker text := 'gnc.drive_soc_evidence_delta_' || pg_trigger_depth();
begin
  if current_setting(marker,true) is distinct from 'on' then return null; end if;
  perform set_config(marker,'off',true);
  if current_setting('app.eval_publication_v309',true)='on' then return null; end if;

  with changed_drive_evidence as materialized (
    select n.unique_id,n.itemcode,n.locationcode,n.lotcode,n.priority,n.photo_link,n.photo_name,n.photo_url,n.photos,
      n.spec,n.caliper,n.av_note,n.pick_note,n.match,n.loc_match_qty,n.date_completed
    from new_drive_evidence n join old_drive_evidence o using(unique_id)
    where (n.photo_link,n.spec,n.caliper,n.av_note,n.pick_note,n.match,n.loc_match_qty,n.date_completed)
      is distinct from (o.photo_link,o.spec,o.caliper,o.av_note,o.pick_note,o.match,o.loc_match_qty,o.date_completed)
  )
  update public.ph_soc_master s
  set photo_link=n.photo_link,photo_name=n.photo_name,photo_url=n.photo_url,photos=n.photos,
    dock_photo_link=case when n.photo_link is null then s.dock_photo_link else n.photo_link end,
    dock_photo_name=case when n.photo_link is null then s.dock_photo_name else n.photo_name end,
    dock_spec=case when n.photo_link is null then s.dock_spec else n.spec end,
    dock_caliper=case when n.photo_link is null then s.dock_caliper else n.caliper end,
    av_note=n.av_note,pick_note=n.pick_note,match=n.match,loc_match_qty=n.loc_match_qty,
    date_completed=case when upper(btrim(coalesce(s.suspend,'')))='SUSPEND' or n.photo_link is null
      then s.date_completed else n.date_completed end
  from changed_drive_evidence n where s.itemcode=n.itemcode and s.locationcode=n.locationcode
    and coalesce(s.lotcode,'')=coalesce(n.lotcode,'') and nullif(btrim(s.lotcode),'') is not null
    and (nullif(btrim(s.priority),'') is null or s.priority=n.priority)
    and not exists(select 1 from public.ph_master_inventory other
      where other.itemcode=n.itemcode and other.locationcode=n.locationcode and other.lotcode=n.lotcode
        and other.unique_id<>n.unique_id and (nullif(btrim(s.priority),'') is null or other.priority=s.priority))
    and n.locationcode!~'^0+[.]0+[.]111$'
    and (s.photo_link,s.dock_spec,s.dock_caliper,s.av_note,s.pick_note,s.match,s.loc_match_qty,s.date_completed)
      is distinct from (n.photo_link,n.spec,n.caliper,n.av_note,n.pick_note,n.match,n.loc_match_qty,n.date_completed)
    and (s.photo_link,s.photo_name,s.photo_url,s.photos,s.dock_photo_link,s.dock_photo_name,
      s.dock_spec,s.dock_caliper,s.av_note,s.pick_note,s.match,s.loc_match_qty,s.date_completed)
      is distinct from (n.photo_link,n.photo_name,n.photo_url,n.photos,coalesce(n.photo_link,s.dock_photo_link),
        case when n.photo_link is null then s.dock_photo_name else n.photo_name end,
        case when n.photo_link is null then s.dock_spec else n.spec end,
        case when n.photo_link is null then s.dock_caliper else n.caliper end,
        n.av_note,n.pick_note,n.match,n.loc_match_qty,
        case when upper(btrim(coalesce(s.suspend,'')))='SUSPEND' or n.photo_link is null
          then s.date_completed else n.date_completed end);
  return null;
end
$function$;

CREATE OR REPLACE FUNCTION private.normalize_soc_itemcode_from_pairs_v23104(p_pairs jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '30s'
 SET lock_timeout TO '2s'
AS $function$
declare normalized_rows integer:=0;
begin
  if coalesce(jsonb_typeof(p_pairs),'')<>'array' then return 0; end if;
  if jsonb_array_length(p_pairs)=0 then return 0; end if;
  with changed_pairs as (
    select distinct upper(btrim(coalesce(row_value->'values',row_value)->>'itemcode')) as itemcode,
      upper(btrim(coalesce(row_value->'values',row_value)->>'locationcode')) as locationcode,
      upper(btrim(coalesce(row_value->'values',row_value)->>'lotcode')) as lotcode
    from jsonb_array_elements(p_pairs) as source(row_value)
    where nullif(btrim(coalesce(row_value->'values',row_value)->>'itemcode'),'') is not null
      and nullif(btrim(coalesce(row_value->'values',row_value)->>'locationcode'),'') is not null
      and nullif(btrim(coalesce(row_value->'values',row_value)->>'lotcode'),'') is not null
  ), impacted_prefixes as (
    select distinct rtrim(upper(btrim(soc.itemcode)),'.') as item_prefix,
      changed.locationcode,changed.lotcode
    from changed_pairs as changed
    join public.ph_soc_master as soc
      on upper(btrim(soc.locationcode))=changed.locationcode
     and upper(btrim(soc.lotcode))=changed.lotcode
     and right(btrim(soc.itemcode),1)='.'
     and changed.itemcode>=rtrim(upper(btrim(soc.itemcode)),'.')||'.'
     and changed.itemcode<rtrim(upper(btrim(soc.itemcode)),'.')||'/'
  ), matched as (
    select soc.unique_id,min(upper(btrim(inventory.itemcode))) as itemcode
    from impacted_prefixes as prefix
    join public.ph_soc_master as soc
      on right(btrim(soc.itemcode),1)='.'
     and rtrim(upper(btrim(soc.itemcode)),'.')=prefix.item_prefix
     and upper(btrim(soc.locationcode))=prefix.locationcode
     and upper(btrim(soc.lotcode))=prefix.lotcode
    join public.ph_master_inventory as inventory
      on upper(btrim(inventory.locationcode))=prefix.locationcode
     and upper(btrim(inventory.lotcode))=prefix.lotcode
     and inventory.itemcode is not null and btrim(inventory.itemcode)<>''
     and upper(btrim(inventory.itemcode))>=prefix.item_prefix||'.'
     and upper(btrim(inventory.itemcode))<prefix.item_prefix||'/'
     and length(upper(btrim(inventory.itemcode)))>length(prefix.item_prefix)+1
    group by soc.unique_id
    having count(distinct upper(btrim(inventory.itemcode)))=1
  )
    update public.ph_soc_master as soc
    set itemcode=matched.itemcode
    from matched
    where soc.unique_id=matched.unique_id and soc.itemcode is distinct from matched.itemcode;
  get diagnostics normalized_rows=row_count;

  return normalized_rows;
end
$function$;

CREATE OR REPLACE FUNCTION private.normalize_soc_itemcode_from_current_master_v23104()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '30s'
 SET lock_timeout TO '5s'
AS $function$
declare normalized_rows integer:=0;
begin
  with matched as (
    select soc.unique_id,min(upper(btrim(inventory.itemcode))) as itemcode
    from public.ph_soc_master as soc
    join public.ph_master_inventory as inventory
      on upper(btrim(inventory.locationcode))=upper(btrim(soc.locationcode))
     and upper(btrim(inventory.lotcode))=upper(btrim(soc.lotcode))
     and inventory.itemcode is not null and btrim(inventory.itemcode)<>''
     and upper(btrim(inventory.itemcode))>=rtrim(upper(btrim(soc.itemcode)),'.')||'.'
     and upper(btrim(inventory.itemcode))<rtrim(upper(btrim(soc.itemcode)),'.')||'/'
     and length(upper(btrim(inventory.itemcode)))>length(rtrim(upper(btrim(soc.itemcode)),'.'))+1
    where right(btrim(soc.itemcode),1)='.'
      and nullif(btrim(soc.locationcode),'') is not null
      and nullif(btrim(soc.lotcode),'') is not null
    group by soc.unique_id,upper(btrim(soc.itemcode)),upper(btrim(soc.locationcode)),upper(btrim(soc.lotcode))
    having count(distinct upper(btrim(inventory.itemcode)))=1
  )
  update public.ph_soc_master as soc
  set itemcode=matched.itemcode
  from matched
  where soc.unique_id=matched.unique_id and soc.itemcode is distinct from matched.itemcode;
  get diagnostics normalized_rows=row_count;
  return normalized_rows;
end
$function$;

CREATE OR REPLACE FUNCTION private.fast_finish_live_ingest_v2369(p_dataset_key text, p_file_meta jsonb, p_rows jsonb, p_preserve_columns text[], p_delete_missing boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '180s'
 SET lock_timeout TO '4s'
AS $function$
declare
  started_at timestamptz:=clock_timestamp();
  revision_key text:=private.fast_erp_dataset_key_v2369(p_dataset_key);
  meta jsonb:=private.fast_erp_file_meta_v2369(p_file_meta);
  run_id uuid:=gen_random_uuid();
  begun jsonb;
  result jsonb;
  finished jsonb;
  rows_with_meta jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception using errcode='42501',message='FAST_ERP_INGEST_FORBIDDEN';
  end if;
  result:=public.check_erp_file_sync_needed_v1(p_dataset_key,meta->>'file_id',meta->>'file_name',
    meta->>'modified_at',meta->>'content_hash');
  if coalesce((result->>'skip')::boolean,false) then
    return result||jsonb_build_object('ok',true,'dataset_key',revision_key,'source_rows',0);
  end if;
  if revision_key not in ('ph_soc_master','ph_reserves','ph_cav_import','ph_warehouse_assigned_items') then
    raise exception using errcode='22023',message='FAST_ERP_DATASET_INVALID';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)<1
     or jsonb_array_length(p_rows)>(case when p_dataset_key='soc' then 100000 else 50000 end) or octet_length(p_rows::text)>67108864 then
    raise exception using errcode='22023',message='FAST_ERP_ROWS_INVALID';
  end if;
  select jsonb_agg(private.fast_erp_clean_row_v2369(row_value)
      ||jsonb_build_object('filename',meta->>'file_name','last_updated',clock_timestamp()) order by ordinality)
  into rows_with_meta
  from jsonb_array_elements(p_rows) with ordinality source_row(row_value,ordinality);
  begun:=public.begin_dataset_import_v1(array[revision_key],run_id,array[revision_key]);
  if coalesce((begun->>'ok')::boolean,false) is distinct from true or begun->>'state'<>'active' then
    raise exception using errcode='55000',message='FAST_ERP_IMPORT_FENCE_FAILED';
  end if;
  result:=private.fast_ingest_snapshot_v2369(to_regclass('public.'||revision_key),rows_with_meta,
    p_preserve_columns,p_delete_missing);
  if revision_key in ('ph_soc_master','ph_reserves') then
    result:=result||jsonb_build_object('history_state','retired','history_queued_rows',0);
  end if;
  finished:=public.finish_dataset_import_with_sources_v1(run_id,jsonb_build_array(jsonb_build_object(
    'key',revision_key,'fileName',meta->>'file_name','fileId',meta->>'file_id')));
  if coalesce((finished->>'ok')::boolean,false) is distinct from true
     or coalesce((finished->>'sourceMetadataStamped')::boolean,false) is distinct from true then
    raise exception using errcode='55000',message='FAST_ERP_IMPORT_FINISH_FAILED';
  end if;
  update public.app_dataset_revisions set source_modified_at=(meta->>'modified_at')::timestamptz,
    source_content_hash=nullif(meta->>'content_hash','') where key=revision_key and state='ready';
  return result||jsonb_build_object('ok',true,'skip',false,'up_to_date',false,'dataset_key',revision_key,
    'file_name',meta->>'file_name','target_ms',2000,
    'duration_ms',round(extract(epoch from clock_timestamp()-started_at)*1000,3));
end
$function$;

CREATE OR REPLACE FUNCTION private.archive_drive_evidence_trigger_v2366()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  has_old_evidence boolean;
  evidence_changed boolean;
  reason text;
begin
  if tg_table_name='ph_master_inventory'
     and coalesce(auth.role(),'')='service_role'
     and current_setting('agdata.bulk_import.'||tg_table_name,true)='on' then
    return new;
  end if;
  has_old_evidence:=jsonb_array_length(case when jsonb_typeof(old.photos)='array' then old.photos else '[]'::jsonb end)>0
    or nullif(btrim(coalesce(old.photo_url,old.photo_link,'')),'') is not null
    or nullif(btrim(coalesce(old.spec,old.caliper,old.av_note,old.pick_note,old.sales_note,'')),'') is not null;
  evidence_changed:=old.photos is distinct from new.photos or old.photo_url is distinct from new.photo_url
    or old.photo_link is distinct from new.photo_link or old.photo_date is distinct from new.photo_date
    or old.spec is distinct from new.spec or old.caliper is distinct from new.caliper
    or old.loc_match_pct is distinct from new.loc_match_pct or old.loc_photo_match is distinct from new.loc_photo_match
    or old.pick_note is distinct from new.pick_note or old.av_note is distinct from new.av_note or old.sales_note is distinct from new.sales_note;
  if not has_old_evidence or not evidence_changed then return new; end if;
  reason:=case when coalesce(new.loc_photo_match,1)=0 then 'zero_photo_match'
    when old.photo_expires_at is not null and old.photo_expires_at<=clock_timestamp() then 'ten_day_expiration'
    when nullif(btrim(coalesce(new.photo_url,new.photo_link,'')),'') is null then 'evidence_cleared'
    else 'evidence_replaced' end;
  insert into prod_private.archive_lines(
    line_key,dataset,source_unique_id,itemcode,commonname,contsize,locationcode,lotcode,season,quantity,on_hand,
    photos,photo_url,photo_date,spec,caliper,loc_match_pct,loc_photo_match,pick_note,av_note,sales_note,
    hold_stop_code,hold_stop_reason,archive_reason,archived_at,updated_at,search_text)
  values(md5(concat_ws('|','master',old.unique_id,coalesce(old.photo_date::text,''),coalesce(old.photo_url,old.photo_link,''),
      coalesce(old.spec,''),coalesce(old.caliper,''),coalesce(old.loc_photo_match::text,''))),
    'DRIVE',old.unique_id,old.itemcode,old.commonname,old.contsize,old.locationcode,old.lotcode,old.season,
    private.archive_numeric_v2366(old.ptravailable),private.archive_numeric_v2366(old.ptronhand),
    private.archive_photo_array_v2366(old.photos,array[old.photo_url,old.photo_link]),coalesce(old.photo_url,old.photo_link),
    old.photo_date::text,old.spec,old.caliper,old.loc_match_pct,old.loc_photo_match,coalesce(old.pick_note,old.picknote),
    old.av_note,coalesce(old.sales_note,old.salesnote),old.holdstopcode,old.holdstopreason,reason,clock_timestamp(),clock_timestamp(),
    lower(concat_ws(' ',old.itemcode,old.commonname,old.contsize,old.locationcode,old.lotcode,old.season)))
  on conflict(dataset,line_key) do update set archive_reason=excluded.archive_reason,updated_at=clock_timestamp();
  return new;
end
$function$;

CREATE OR REPLACE FUNCTION private.archive_dock_accountability_trigger_v2366()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  payload jsonb:=to_jsonb(new);
  trip_value text:=nullif(btrim(payload->>'tripnumber'),'');
  dock_value text:=nullif(btrim(payload->>'dock_num'),'');
  source_value text:=coalesce(nullif(btrim(payload->>'unique_id'),''),nullif(btrim(payload->>'source_master_unique_id'),''),nullif(btrim(payload->>'issue_source_unique_id'),''));
begin
  if tg_table_name='ph_dock_trip_status' then
    update prod_private.archive_lines set checker=nullif(btrim(payload->>'checker'),''),inspector=nullif(btrim(payload->>'inspector'),''),
      mistake=nullif(btrim(payload->>'mistake'),''),dock_status=nullif(btrim(payload->>'status'),''),updated_at=clock_timestamp()
    where dataset='ORDER' and ((trip_value is not null and tripnumber=trip_value) or (trip_value is null and dock_value is not null and dock_num=dock_value));
    insert into prod_private.archive_lines(line_key,source_unique_id,dataset,customer_name,consignee_name,
      search_text,folder_key,tripnumber,dock_num,checker,inspector,mistake,dock_status,itemcode,commonname,archived_at,updated_at)
    values(md5(concat_ws('|','trip',trip_value,dock_value)),concat_ws(':',trip_value,dock_value),'ORDER','Dock Trips','Unassigned',
      lower(concat_ws(' ','Dock Trips Unassigned',trip_value,dock_value,'Dock Trip Accountability')),concat_ws(' • ','Trip '||coalesce(trip_value,'—'),'Dock '||coalesce(dock_value,'—')),
      trip_value,dock_value,payload->>'checker',payload->>'inspector',payload->>'mistake',payload->>'status',
      '__TRIP__','Dock Trip Accountability',coalesce((payload->>'created_at')::timestamptz,clock_timestamp()),clock_timestamp())
    on conflict(dataset,line_key) do update set checker=excluded.checker,inspector=excluded.inspector,mistake=excluded.mistake,
      dock_status=excluded.dock_status,updated_at=clock_timestamp();
  elsif tg_table_name='ph_dock_team_status' then
    update prod_private.archive_lines set checker=nullif(btrim(payload->>'checker'),''),inspector=nullif(btrim(payload->>'inspector'),''),
      mistake=nullif(btrim(payload->>'mistake'),''),dock_status=nullif(btrim(payload->>'status'),''),updated_at=clock_timestamp()
    where dataset='ORDER' and dock_num=dock_value;
  elsif tg_table_name='ph_dock_item_status' then
    update prod_private.archive_lines set item_check_status=case
      when coalesce((payload->>'checker_done')::boolean,false) and coalesce((payload->>'inspector_done')::boolean,false) then 'Checked + Inspected'
      when coalesce((payload->>'checker_done')::boolean,false) then 'Checked'
      when coalesce((payload->>'inspector_done')::boolean,false) then 'Inspected' else null end,updated_at=clock_timestamp()
    where dataset='ORDER' and source_unique_id=source_value;
  elsif tg_table_name='ph_dock_issue_status' then
    update prod_private.archive_lines set issue_status=payload->>'issue_state',issue_note=payload->>'issue_note',
      issue_photos=private.archive_photo_array_v2366(null,array[payload->>'issue_photo_link',payload->>'source_photo_link']),
      updated_at=clock_timestamp()
    where dataset='ORDER' and source_unique_id=source_value;
  end if;
  return new;
end
$function$;

do $retire$
begin
    if exists(select from private.erp_sync_jobs where active or request_lease_until>now())
        or exists(select from private.erp_order_history_rows_v3046)
        or exists(select from private.erp_soc_history_jobs_v3046)
        or exists(select from private.erp_drive_final_certificates_v3078)
        or exists(select from private.fast_erp_stage_runs_v1 where dataset_key='drive_around'
            and stage_state='staging' and expires_at>now()) then
        raise exception 'Pending archive or active Drive work';
    end if;
    if exists(select from cron.job where jobid=60) then raise exception 'Unexpected job 60'; end if;
    if not exists(select from cron.job where jobid=62 and jobname='agdata-erp-soc-history-v3046'
        and command=$job$set statement_timeout = '12s'; select private.drain_erp_soc_history_v3046();$job$) then raise exception 'Job 62 drift'; end if;
    if cron.unschedule(62) is not true then raise exception 'Job 62 not removed'; end if;
    if not exists(select from cron.job where jobid=63 and jobname='agdata-erp-order-history-v3046'
        and command=$job$set statement_timeout = '12s'; select private.drain_erp_order_history_v3046();$job$) then raise exception 'Job 63 drift'; end if;
    if cron.unschedule(63) is not true then raise exception 'Job 63 not removed'; end if;
end $retire$;

drop trigger ph_orders_history_block_delete_v2366 on public.ph_orders_history restrict;
drop trigger ph_orders_history_block_truncate_v2366 on public.ph_orders_history restrict;
drop trigger ph_reserves_history_block_delete_v2366 on public.ph_reserves_history restrict;
drop trigger ph_reserves_history_block_truncate_v2366 on public.ph_reserves_history restrict;
drop trigger ph_drive_mode_history_block_delete_v2366 on public.ph_drive_mode_history restrict;
drop trigger ph_drive_mode_history_block_truncate_v2366 on public.ph_drive_mode_history restrict;
drop trigger ph_orders_history_state_merge_v2366 on public.ph_orders_history restrict;
drop trigger ph_reserves_history_state_merge_v2366 on public.ph_reserves_history restrict;
drop trigger ph_drive_mode_history_state_merge_v2366 on public.ph_drive_mode_history restrict;
drop trigger ph_soc_master_archive_v2366 on public.ph_soc_master restrict;
drop trigger ph_soc_master_archive_v2366_update on public.ph_soc_master restrict;
drop trigger ph_reserves_archive_v2366 on public.ph_reserves restrict;
drop trigger ph_reserves_archive_v2366_update on public.ph_reserves restrict;
drop trigger drive_input_insert_v3078 on private.erp_drive_typed_rows_v3077 restrict;
drop trigger drive_input_update_v3078 on private.erp_drive_typed_rows_v3077 restrict;
drop trigger drive_input_delete_v3078 on private.erp_drive_typed_rows_v3077 restrict;
drop trigger drive_input_truncate_v3078 on private.erp_drive_typed_rows_v3077 restrict;
drop trigger verify_drive_certificate_transition_v3078 on private.erp_drive_final_certificates_v3078 restrict;

drop function private.finish_drive_mode_projection_v3039(text,integer,integer) restrict;
drop function private.drive_mode_projection_matches_source_v3039(text,date,integer) restrict;
drop function private.drive_mode_projection_keys_v3039(text,date,integer) restrict;
drop function private.run_historical_state_dedup_v2366() restrict;
drop function private.compact_history_states_v2366() restrict;
drop function private.archive_soc_order_trigger_v2366() restrict;
drop function private.archive_reserve_trigger_v2366() restrict;
drop function private.drain_erp_soc_history_v3046() restrict;
drop function private.drain_erp_order_history_v3046() restrict;
drop function private.refresh_soc_order_history_v2366(text) restrict;
drop function private.refresh_reserve_history_v2366(text) restrict;
drop function private.read_erp_order_history_row_v3046(text,text) restrict;
drop function private.freeze_erp_order_history_rows_v3046(text,text) restrict;
drop function private.prepare_drive_typed_part_v3077(uuid) restrict;
drop function private.load_drive_erp_publication_input_v3042(uuid) restrict;
drop function private.load_drive_preparation_seal_v3078(uuid) restrict;
drop function private.seal_drive_preparation_v3078(uuid) restrict;
drop function private.load_drive_typed_checkpoint_v3077(uuid) restrict;
drop function private.prepare_drive_work_v3078(uuid) restrict;
drop function private.copy_drive_work_range_v3078(uuid,integer,integer) restrict;
drop function private.drive_typed_slice_v3078(text,integer,integer,integer) restrict;
drop function private.drive_work_mask_hash_v3078(text[],text[]) restrict;
drop function private.merge_compact_history_state_v2366() restrict;
drop function private.verify_drive_certificate_transition_v3078() restrict;
drop function private.certify_drive_final_input_v3078(uuid) restrict;
drop function private.assert_drive_typed_checkpoint_v3077(uuid) restrict;
drop function private.load_drive_work_v3078(uuid) restrict;
drop function private.drive_checkpoint_signature_v3078(uuid) restrict;
drop function private.assert_drive_work_shape_v3078() restrict;
drop function private.lock_drive_final_input_v3078(uuid) restrict;
drop function private.match_drive_final_certificate_v3078(private.fast_erp_stage_runs_v1) restrict;
drop function private.orders_history_state_hash_v2366(ph_orders_history) restrict;
drop function private.reserves_history_state_hash_v2366(ph_reserves_history) restrict;
drop function private.drive_mode_history_state_hash_v2366(ph_drive_mode_history) restrict;

drop table public.ph_drive_mode_history restrict;
drop table public.ph_reserves_history restrict;
drop table public.ph_orders_history restrict;
drop table private.erp_order_history_rows_v3046 restrict;
drop table private.erp_drive_typed_rows_v3077 restrict;
drop function private.drive_typed_metadata_hash_v3077(bigint,jsonb,numeric,numeric,numeric,integer,text[],text[],text,text) restrict;
