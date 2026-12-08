-- Run as a standalone statement after the flag column migration.
create index concurrently if not exists prod_gnc_drive_flag_metadata_rows
  on public.prod_gnc_inventory_master (warehouse_id, unique_id)
  where drive_flag_metadata is not null and source_record_kind = 'DRIVE' and is_active;
