-- Bloomscapes v3.1.121 source 4e1a2614, 20261207195000.
-- Port to the AgMetric inventory and access owners without backfilling flag state.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '25s';

alter table public.prod_gnc_inventory_master
  add column if not exists drive_flag_metadata jsonb;

grant select (drive_flag_metadata) on public.prod_gnc_inventory_master to authenticated;

create or replace function public.prod_gnc_drive_nursery_flags_read(p_farm text, p_after text default '')
returns table(unique_id text, drive_flag_metadata jsonb)
language sql stable security invoker set search_path = '' as $read$
  select i.unique_id, i.drive_flag_metadata
  from public.prod_gnc_inventory_master i
  where i.warehouse_id = p_farm::public.prod_gnc_warehouse
    and i.unique_id > p_after
    and i.source_record_kind = 'DRIVE' and i.is_active
    and i.drive_flag_metadata is not null
    and i.drive_flag_metadata->>'row_id' = i.unique_id
    and i.drive_flag_metadata->>'farm' = p_farm
  order by i.unique_id
  limit 200;
$read$;

create or replace function prod_private.prod_drive_nursery_flag_state(
  prior jsonb, p_action text, p_color text, p_actor text, p_at timestamptz
) returns jsonb
language plpgsql set search_path = '' as $state$
declare
  result jsonb := coalesce(prior, '{"ta_list_queued":false}');
begin
  if p_action = 'flag' or (p_action = 'queue' and result->>'dead_pulled_flag_color' is null) then
    result := result || jsonb_build_object('dead_pulled_flag_color', coalesce(p_color, 'Orange'),
      'dead_pulled_at', p_at, 'dead_pulled_by', p_actor);
  elsif p_action = 'clear' then
    result := result || '{"dead_pulled_flag_color":null,"dead_pulled_at":null,"dead_pulled_by":null}';
  end if;
  if p_action = 'queue' and not coalesce((result->>'ta_list_queued')::boolean, false) then
    result := result || jsonb_build_object('ta_list_queued', true, 'ta_list_queued_at', p_at,
      'ta_list_queued_by', p_actor);
  end if;
  return result;
end;
$state$;

create or replace function public.prod_gnc_drive_nursery_flag_write(
  p_farm text, p_uid text, p_action text, p_color text, p_revision uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $write$
declare
  actor text := prod_private.prod_actor_username();
  prior jsonb;
  result jsonb;
begin
  if actor is null or p_farm is null or prod_private.prod_can_read(p_farm, 'inventory', 'drive') is not true
     or public.prod_gnc_effective_access('inventory', 'drive') is distinct from 'FULL_EDIT' then
    raise insufficient_privilege using message = 'Drive flag access denied';
  end if;
  if p_action is null or p_action not in ('flag', 'clear', 'queue')
     or (p_action = 'flag' and not coalesce(p_color in ('Orange', 'Green', 'Yellow and black', 'Blue',
       'White', 'Red', 'Blue and white polka dots', 'Yellow', 'Purple'), false))
     or (p_action <> 'flag' and p_color is not null) then
    raise invalid_parameter_value using message = 'Invalid Drive flag command';
  end if;
  select i.drive_flag_metadata into prior
  from public.prod_gnc_inventory_master i
  where i.warehouse_id = p_farm::public.prod_gnc_warehouse and i.unique_id = p_uid
    and i.source_record_kind = 'DRIVE' and i.is_active
    and not exists (
      select from prod_private.prod_self_inventory_scope() s
      where not prod_private.prod_inventory_scope_allows(s.warehouses, s.plantgroups, p_farm, i.plantgroupcode)
    )
  for update;
  if not found then
    raise no_data_found using message = 'Exact active Drive row required';
  end if;
  if prior->>'row_id' is distinct from p_uid or prior->>'farm' is distinct from p_farm then
    prior := null;
  end if;
  if (prior->>'revision')::uuid is distinct from p_revision then
    raise serialization_failure using message = 'Drive flag changed. Refresh before retrying.';
  end if;
  result := prod_private.prod_drive_nursery_flag_state(prior, p_action, p_color, actor, clock_timestamp());
  if result is not distinct from prior then
    return prior;
  end if;
  result := result || jsonb_build_object('row_id', p_uid, 'farm', p_farm, 'revision', gen_random_uuid());
  update public.prod_gnc_inventory_master set drive_flag_metadata = result
  where warehouse_id = p_farm::public.prod_gnc_warehouse and unique_id = p_uid
    and source_record_kind = 'DRIVE' and is_active;
  return result;
end;
$write$;

revoke all on function prod_private.prod_drive_nursery_flag_state(jsonb, text, text, text, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.prod_gnc_drive_nursery_flags_read(text, text),
  public.prod_gnc_drive_nursery_flag_write(text, text, text, text, uuid) from public, anon, service_role;
grant execute on function public.prod_gnc_drive_nursery_flags_read(text, text),
  public.prod_gnc_drive_nursery_flag_write(text, text, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
