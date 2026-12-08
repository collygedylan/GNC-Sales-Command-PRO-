-- Apply each statement independently in autocommit on the live AgMetric project.
-- The Shipping stops view filters this expression before its lateral SOC lookup.
-- Full expression statistics distinguish the few docked orders from the nulls.
CREATE INDEX CONCURRENTLY IF NOT EXISTS prod_ph_soc_dock_presence_idx
  ON public.prod_gnc_10_ph_soc_open_orders ((nullif(btrim(payload->>'dock'), '')));

-- Match the Drive view's warehouse predicate and physical pagination order.
CREATE INDEX CONCURRENTLY IF NOT EXISTS prod_gnc_drive_farm_uid_idx
  ON public.prod_gnc_inventory_master (warehouse_id, unique_id) WHERE is_drive_row;

CREATE INDEX CONCURRENTLY IF NOT EXISTS prod_gnc_drive_farm_updated_uid_idx
  ON public.prod_gnc_inventory_master (warehouse_id, updated_at, unique_id) WHERE is_drive_row;

-- Index the exact historical-note arm of the location evidence union.
CREATE INDEX CONCURRENTLY IF NOT EXISTS prod_agmetric_location_note_exact_idx
  ON public.prod_agmetric_location_note_history (itemcode, locationcode, lotcode);

VACUUM (ANALYZE) public.prod_gnc_10_ph_soc_open_orders;
VACUUM (ANALYZE) public.prod_gnc_inventory_master;
VACUUM (ANALYZE) public.prod_gnc_soc_orders_reserves;
VACUUM (ANALYZE) public.prod_gnc_field_jobs_y_grading;
VACUUM (ANALYZE) public.prod_agmetric_location_note_history;
