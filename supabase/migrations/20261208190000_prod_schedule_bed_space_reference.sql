-- Reference-only projection of the v3.1.121 production schedule.
-- Receipt keys retain the staging schedule row UUID and approved extract hash.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '25s';

create or replace function prod_private.prod_bed_space_parent(p_location text)
returns text
language sql immutable strict set search_path = '' as $block$
  select coalesce(
    (select m[1] || '.' || lpad(m[2], 2, '0') || '.000' from regexp_match(upper(btrim(p_location)),
      '^([A-Z])[ .-]*([0-9]{1,2})(?:[ .-](?:[0-9]{1,3}|EAST))?$') m),
    (select m[2] || '.' || lpad(m[1], 2, '0') || '.000' from regexp_match(upper(btrim(p_location)),
      '^([0-9]{1,2})[ .-]*([A-Z])$') m));
$block$;

create table if not exists public.prod_schedule_bed_space_reference (
  schedule_row_id uuid primary key,
  warehouse_id public.prod_gnc_warehouse not null,
  production_year integer not null check (production_year between 2020 and 2099),
  sched_line_id text not null,
  itemcode text not null check (btrim(itemcode) <> ''),
  contsize text,
  target_location_code text,
  block_location text generated always as (prod_private.prod_bed_space_parent(target_location_code)) stored,
  remaining_to_plant integer not null check (remaining_to_plant > 0),
  planting_type text,
  production_source text,
  shift_from_itemcode text,
  shift_from_contsize text,
  shift_from_locations jsonb check (shift_from_locations is null or jsonb_typeof(shift_from_locations) = 'array'),
  source_updated_at timestamptz not null,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$')
);

alter table public.prod_schedule_bed_space_reference enable row level security;
alter table public.prod_schedule_bed_space_reference force row level security;
revoke all on public.prod_schedule_bed_space_reference from public, anon, authenticated, service_role;
grant select on public.prod_schedule_bed_space_reference to anon, authenticated, service_role;

create table if not exists prod_private.prod_schedule_bed_space_publications (
  production_year integer primary key,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_rows integer not null check (source_rows > 0),
  published_at timestamptz not null default now()
);

alter table prod_private.prod_schedule_bed_space_publications enable row level security;
alter table prod_private.prod_schedule_bed_space_publications force row level security;
revoke all on prod_private.prod_schedule_bed_space_publications from public, anon, authenticated, service_role;

create or replace function prod_private.prod_schedule_bed_space_is_published(p_year integer, p_sha text)
returns boolean language sql stable security definer set search_path = '' as $published$
  select exists (
    select from prod_private.prod_schedule_bed_space_publications where production_year = p_year and source_sha256 = p_sha
  );
$published$;

revoke all on function prod_private.prod_schedule_bed_space_is_published(integer, text) from public, anon, service_role;
grant execute on function prod_private.prod_schedule_bed_space_is_published(integer, text) to authenticated;

do $policy$
begin
  if not exists (
    select from pg_policy where polrelid = 'public.prod_schedule_bed_space_reference'::regclass
      and polname = 'prod_schedule_bed_space_reference_read'
  ) then
    create policy prod_schedule_bed_space_reference_read on public.prod_schedule_bed_space_reference
      for select to authenticated
      using (prod_private.prod_can_read(warehouse_id::text, 'inventory', 'drive')
        and (select public.prod_gnc_can_manage_consolidation())
        and prod_private.prod_schedule_bed_space_is_published(production_year, source_sha256));
  else
    alter policy prod_schedule_bed_space_reference_read on public.prod_schedule_bed_space_reference
      using (prod_private.prod_can_read(warehouse_id::text, 'inventory', 'drive')
        and (select public.prod_gnc_can_manage_consolidation())
        and prod_private.prod_schedule_bed_space_is_published(production_year, source_sha256));
  end if;
end;
$policy$;

create or replace function prod_private.prod_work_block_capacity(p_farm public.prod_gnc_warehouse, p_block text)
returns numeric
language sql stable set search_path = '' as $capacity$
  select case when p_farm = '10-PH' then (
    select b.total_beds from public.prod_ph_location_beds b
    where b.active and b.bay = '000' and b.locationcode = p_block and b.total_beds > 0
  ) else (
    select sum(b.bed_count) from public.prod_gnc_00_core_block_beds_cpb b
    where b.warehouse_id = p_farm and b.bed_count > 0
      and prod_private.prod_bed_space_parent(b.location_code) = p_block
  ) end;
$capacity$;

revoke all on function prod_private.prod_work_block_capacity(public.prod_gnc_warehouse, text)
  from public, anon, authenticated, service_role;

create or replace function public.prod_read_bloom_work_bed_space_v1(
  p_farm text, p_block text, p_itemcode text, p_contsize text
) returns jsonb
language plpgsql stable security definer
set search_path = ''
set statement_timeout = '4s' as $bed$
declare
  farm public.prod_gnc_warehouse;
begin
  if p_farm is null or p_farm not in ('10-PH', '20-TX', '40-NC', '60-HL')
     or prod_private.prod_can_read(p_farm, 'inventory', 'drive') is not true
     or public.prod_gnc_can_manage_consolidation() is not true
     or exists (select from prod_private.prod_self_inventory_scope() s where s.plantgroups is not null) then
    raise insufficient_privilege using message = 'Consolidation access and full crop visibility are required';
  end if;
  if p_block is null or p_block is distinct from prod_private.prod_bed_space_parent(p_block)
     or length(p_itemcode) > 50 or length(p_contsize) > 32 then
    raise invalid_parameter_value using message = 'Invalid work project bed-space scope';
  end if;
  farm := p_farm::public.prod_gnc_warehouse;
  if not exists (
    select from public.prod_schedule_bed_space_reference s
    join prod_private.prod_schedule_bed_space_publications p using (production_year, source_sha256)
    where s.warehouse_id = farm
  ) then
    raise object_not_in_prerequisite_state using message = 'Production schedule reference is missing for this farm';
  end if;
  return (
    with live as (
      select i.itemcode, i.contsize, prod_private.prod_stock_quantity(i.ptronhand) as quantity, 'live' as kind
      from public.prod_gnc_effective_inventory i
      join public.prod_gnc_inventory_master m on m.warehouse_id = i.warehouse_id
        and m.unique_id = i.unique_id and m.source_record_kind = 'DRIVE' and m.is_active
        and m.is_drive_row and m.present_in_drive and m.itemcode = i.itemcode
        and m.locationcode = i.locationcode and m.lotcode is not distinct from i.lotcode
      where i.warehouse_id = farm and i.is_drive_row and i.present_in_drive
        and prod_private.prod_bed_space_parent(i.locationcode) = p_block
        and prod_private.prod_stock_quantity(i.ptronhand) > 0
    ), inputs as (
      select * from live
      union all
      select s.itemcode, s.contsize, s.remaining_to_plant, 'schedule'
      from public.prod_schedule_bed_space_reference s
      join prod_private.prod_schedule_bed_space_publications p using (production_year, source_sha256)
      where s.warehouse_id = farm and s.block_location = p_block
      union all select p_itemcode, p_contsize, null, 'source'
    ), rated as (
      select i.kind, i.quantity, i.itemcode,
        coalesce(c.cpb, prod_private.prod_consolidation_default_cpb(i.contsize)) as cpb
      from inputs i left join public.prod_ph_item_cpb c on c.itemcode = btrim(i.itemcode) and c.cpb > 0
    )
    select jsonb_build_object('farm', p_farm, 'block', p_block,
      'totalBlockBeds', prod_private.prod_work_block_capacity(farm, p_block),
      'sourceCpb', max(cpb) filter (where kind = 'source'),
      'inventory', coalesce(jsonb_agg(jsonb_build_object('itemcode', itemcode, 'quantity', quantity, 'cpb', cpb))
        filter (where kind = 'live'), '[]'::jsonb),
      'plantings', coalesce(jsonb_agg(jsonb_build_object('quantity', quantity, 'cpb', cpb))
        filter (where kind = 'schedule'), '[]'::jsonb))
    from rated
  );
end;
$bed$;

revoke all on function prod_private.prod_bed_space_parent(text) from public, anon, authenticated, service_role;
revoke all on function public.prod_read_bloom_work_bed_space_v1(text, text, text, text) from public, anon, service_role;
grant execute on function public.prod_read_bloom_work_bed_space_v1(text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
