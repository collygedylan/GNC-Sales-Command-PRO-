-- Exact note hydration scopes Request evidence before the per-row access checks.
-- Apply independently in autocommit on the pinned AgMetric project.
CREATE INDEX CONCURRENTLY IF NOT EXISTS prod_gnc_request_note_item_uid_idx
  ON public.prod_gnc_field_jobs_y_grading (warehouse_id, itemcode, record_kind, unique_id)
  WHERE record_kind IN ('REQUEST_PENDING', 'REQUEST_COMPLETED');
