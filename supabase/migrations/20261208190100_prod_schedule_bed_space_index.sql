create index concurrently if not exists prod_schedule_bed_space_reference_farm_block
  on public.prod_schedule_bed_space_reference (warehouse_id, block_location)
  where block_location is not null;
