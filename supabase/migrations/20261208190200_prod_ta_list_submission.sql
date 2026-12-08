-- v3.1.121 TA confirmation on the production inventory and mail owners.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '25s';

create or replace function prod_private.prod_ta_request_rows(p_rows jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $rows$
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Invalid TA List confirmation';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or exists (
    select from jsonb_array_elements(p_rows) v
    where jsonb_typeof(v) <> 'object' or coalesce(length(v->>'row_id'), 0) not between 1 and 250
      or coalesce(v->>'revision', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or coalesce(v->>'qty', '') !~ '^[1-9][0-9]{0,8}$'
  ) or (select count(distinct v->>'row_id') from jsonb_array_elements(p_rows) v) <> jsonb_array_length(p_rows) then
    raise invalid_parameter_value using message = 'Invalid TA List rows or quantities';
  end if;
  return (select jsonb_agg(jsonb_build_object('row_id', v->>'row_id', 'revision', (v->>'revision')::uuid,
    'qty', (v->>'qty')::integer) order by (v->>'row_id') collate "C") from jsonb_array_elements(p_rows) v);
end;
$rows$;

create or replace function prod_private.prod_ta_list_receipt(
  p_farm text, p_actor text, p_command uuid, p_rows jsonb
) returns jsonb language plpgsql stable set search_path = '' as $receipt$
declare
  archived jsonb;
  flags jsonb;
  delivery uuid;
begin
  select jsonb_agg(jsonb_build_object('row_id', a.row_id, 'revision', a.prior_revision,
    'qty', a.confirmed_ta_qty) order by a.row_id collate "C"),
    jsonb_agg(a.flag_receipt order by a.row_id collate "C"), (array_agg(a.event_id))[1]
  into archived, flags, delivery
  from prod_private.prod_ta_list_archive a
  where a.command_id = p_command and a.farm = p_farm and a.submitted_by = p_actor;
  if archived is distinct from p_rows then
    raise sqlstate 'PT409' using message = 'TA List command already used with a different submission';
  end if;
  return jsonb_build_object('command_id', p_command, 'farm', p_farm, 'rows', flags, 'event_id', delivery);
end;
$receipt$;

create or replace function prod_private.prod_confirm_ta_row(
  p_farm public.prod_gnc_warehouse, p_actor text, p_when timestamptz, p_command uuid, p_row jsonb
) returns jsonb language plpgsql set search_path = '' as $row$
declare
  uid text := p_row->>'row_id';
  quantity integer := (p_row->>'qty')::integer;
  revision uuid := (p_row->>'revision')::uuid;
  live record;
  flags jsonb;
begin
  select i.drive_flag_metadata into flags from public.prod_gnc_inventory_master i
  where i.warehouse_id = p_farm and i.unique_id = uid and i.source_record_kind = 'DRIVE'
    and i.is_active and i.is_drive_row and i.present_in_drive
    and not exists (
      select from prod_private.prod_self_inventory_scope() s
      where not prod_private.prod_inventory_scope_allows(s.warehouses, s.plantgroups, p_farm::text, i.plantgroupcode)
    )
  for update;
  if flags->>'farm' is distinct from p_farm::text or flags->>'row_id' is distinct from uid
     or flags->>'ta_list_queued' is distinct from 'true' or (flags->>'revision')::uuid is distinct from revision then
    raise serialization_failure using message = 'TA List row changed. Refresh before retrying.';
  end if;
  select i.itemcode, i.commonname, i.contsize, i.locationcode, i.lotcode,
    prod_private.prod_stock_quantity(i.ptronhand) as on_hand into live
  from public.prod_gnc_effective_inventory i
  where i.warehouse_id = p_farm and i.unique_id = uid and i.is_drive_row and i.present_in_drive;
  if live.on_hand is null or quantity > live.on_hand then
    raise invalid_parameter_value using message = 'Confirmed Throwaway Qty exceeds current On Hand';
  end if;
  flags := flags || jsonb_build_object('ta_list_queued', false, 'revision', gen_random_uuid(),
    'confirmed_ta_qty', quantity, 'submitted_by', p_actor, 'submitted_at', p_when);
  update public.prod_gnc_inventory_master set drive_flag_metadata = flags
  where warehouse_id = p_farm and unique_id = uid and source_record_kind = 'DRIVE' and is_active;
  insert into prod_private.prod_ta_list_archive (command_id, farm, row_id, prior_revision, confirmed_ta_qty,
    submitted_by, submitted_at, flag_receipt, event_id)
  values (p_command, p_farm::text, uid, revision, quantity, p_actor, p_when, flags, p_command);
  return jsonb_build_object('itemcode', live.itemcode, 'commonname', live.commonname, 'contsize', live.contsize,
    'locationcode', live.locationcode, 'lotcode', live.lotcode, 'ptronhand', live.on_hand, 'qty', quantity,
    'action', 'TA List Throwaway', 'locationnote', 'Confirmed Throwaway Qty: ' || quantity);
end;
$row$;

create or replace function prod_private.prod_enqueue_ta_note(
  p_farm text, p_actor text, p_when timestamptz, p_command uuid, p_items jsonb
) returns void language plpgsql set search_path = '' as $mail$
declare
  recipients text[];
  delivery public.prod_gnc_00_core_email_outbox;
  summary text;
begin
  select array_agg(distinct lower(btrim(a.email)) order by lower(btrim(a.email))) into recipients
  from public.prod_gnc_00_core_users u join auth.users a on a.id = u.auth_user_id
  where u.username in ('dylan_collyge', 'sharon_combs', 'megan_kelly')
    and u.disabled_at is null and not u.sandbox_suppress_outbound and a.email_confirmed_at is not null
    and btrim(a.email) ~* '^[a-z0-9._%+-]+@[a-z0-9.-]+[.][a-z]{2,}$';
  if cardinality(recipients) is distinct from 3
     or not prod_private.prod_secondary_mail_event('bloom_purpose_report', p_when) then
    raise object_not_in_prerequisite_state using message = 'TA List delivery requires the production Note route and three verified recipients';
  end if;
  select string_agg(concat_ws(' | ', v->>'itemcode', v->>'commonname', v->>'contsize', v->>'lotcode',
    v->>'locationcode', v->>'locationnote'), chr(10) order by ordinal)
  into summary from jsonb_array_elements(p_items) with ordinality r(v, ordinal);
  insert into public.prod_gnc_00_core_email_outbox (event_id, event_key, event_type, request_id, request_folder, status, payload)
  values (p_command, 'prod-send-note:' || p_command, 'bloom_purpose_report', p_command::text, 'TA List', 'pending',
    jsonb_build_object('actor', p_actor, 'requestedBy', p_actor, 'submittedAt', p_when,
      'reasonLabel', 'Confirmed throwaway quantities', 'reason', 'TA List confirmation for ' || p_farm,
      'actionLabel', 'Send as Note', 'brandLabel', 'TA List Throwaway Summary', 'purpose', 'note',
      'subject', 'TA List Throwaway Summary | ' || p_farm, 'farm_code', p_farm,
      'items', p_items, 'itemsCount', jsonb_array_length(p_items), 'to', recipients,
      'formattedItemsText', concat_ws(chr(10), 'TA List Throwaway Summary | ' || p_farm,
        'Submitted by ' || p_actor || ' at ' || p_when::text, summary)))
  returning * into delivery;
  if delivery.status is distinct from 'pending' or delivery.payload->'original_to' is distinct from to_jsonb(recipients)
     or delivery.payload->>'delivery_owner' is distinct from 'prod-app-request-worker'
     or prod_private.prod_secondary_mail_source(delivery) is not true then
    raise object_not_in_prerequisite_state using message = 'Production worker did not accept the TA List delivery envelope';
  end if;
end;
$mail$;

create or replace function public.prod_gnc_confirm_ta_list_v1(p_farm text, p_command uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = ''
set lock_timeout = '2s' as $confirm$
declare
  actor text := prod_private.prod_actor_username();
  submitted timestamptz := clock_timestamp();
  rows jsonb;
  choice jsonb;
  items jsonb := '[]';
begin
  if actor is null or p_farm is null or prod_private.prod_can_read(p_farm, 'inventory', 'drive') is not true
     or public.prod_gnc_effective_access('inventory', 'drive') is distinct from 'FULL_EDIT' then
    raise insufficient_privilege using message = 'TA List access denied';
  end if;
  if p_command is null then
    raise invalid_parameter_value using message = 'TA List confirmation requires a command ID';
  end if;
  rows := prod_private.prod_ta_request_rows(p_rows);
  perform pg_advisory_xact_lock(hashtextextended('prod-ta-list:' || p_command::text, 0));
  if exists (select from prod_private.prod_ta_list_archive where command_id = p_command) then
    return prod_private.prod_ta_list_receipt(p_farm, actor, p_command, rows);
  end if;
  for choice in select * from jsonb_array_elements(rows) loop
    items := items || jsonb_build_array(
      prod_private.prod_confirm_ta_row(p_farm::public.prod_gnc_warehouse, actor, submitted, p_command, choice));
  end loop;
  perform prod_private.prod_enqueue_ta_note(p_farm, actor, submitted, p_command, items);
  return prod_private.prod_ta_list_receipt(p_farm, actor, p_command, rows);
end;
$confirm$;

revoke all on function prod_private.prod_ta_request_rows(jsonb),
  prod_private.prod_ta_list_receipt(text, text, uuid, jsonb),
  prod_private.prod_confirm_ta_row(public.prod_gnc_warehouse, text, timestamptz, uuid, jsonb),
  prod_private.prod_enqueue_ta_note(text, text, timestamptz, uuid, jsonb)
  from public, anon, authenticated, service_role;

revoke all on function public.prod_gnc_confirm_ta_list_v1(text, uuid, jsonb) from public, anon;
grant execute on function public.prod_gnc_confirm_ta_list_v1(text, uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
