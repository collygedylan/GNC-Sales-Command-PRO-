-- Additive Park Hill and farm-scoped evidence cursor. Existing view callers keep
-- their installed contract. Keep the global native-over-history UID precedence.
-- Bulk hydration uses active evidence. Exact item reads also include completed
-- Request notes, preserving detail and archived Request evidence.
BEGIN;

CREATE FUNCTION public.prod_gnc_read_location_note_page_v1(
    p_farm public.prod_gnc_warehouse,
    p_after text DEFAULT '',
    p_limit integer DEFAULT 500,
    p_items text[] DEFAULT NULL
) RETURNS SETOF public.prod_ph_location_sales_notes
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, pg_catalog
AS $read$
WITH native_notes AS NOT MATERIALIZED (
         SELECT 'inventory'::text AS note_source, prod_gnc_effective_inventory.unique_id,
            prod_gnc_effective_inventory.warehouse_id,
            prod_gnc_effective_inventory.itemcode,
            prod_gnc_effective_inventory.locationcode,
            prod_gnc_effective_inventory.lotcode,
            prod_gnc_effective_inventory.spec,
            prod_gnc_effective_inventory.caliper,
            prod_gnc_effective_inventory.match,
            prod_gnc_effective_inventory.loc_match_qty,
            prod_gnc_effective_inventory.av_note,
            prod_gnc_effective_inventory.pic_note AS pick_note,
            prod_gnc_effective_inventory.sales_note AS comments,
            prod_gnc_effective_inventory.photo_link,
            prod_gnc_effective_inventory.photo_name,
            prod_gnc_effective_inventory.locationnote,
            prod_gnc_effective_inventory.last_updated,
            prod_gnc_effective_inventory.date_completed,
            to_char(prod_gnc_effective_inventory.photo_date, 'MM/DD/YY'::text) AS photo_date,
            prod_gnc_effective_inventory.photos,
            prod_gnc_effective_inventory.photo_url
           FROM prod_gnc_effective_inventory
          WHERE prod_gnc_effective_inventory.is_drive_row AND (prod_gnc_effective_inventory.warehouse_id::text = ANY (ARRAY['10-PH'::text, '60-HL'::text, '20-TX'::text, '40-NC'::text]))
        UNION ALL
         SELECT r.record_kind AS note_source, r.unique_id,
            r.warehouse_id,
            r.itemcode,
            r.locationcode,
            r.lotcode,
            r.req_spec AS spec,
            r.req_caliper AS caliper,
            r.req_match AS match,
            NULL::text AS loc_match_qty,
            r.av_note,
            r.req_pic_note AS pick_note,
            r.req_comments AS comments,
            r.req_photo_link AS photo_link,
            r.req_photo_name AS photo_name,
            NULL::text AS locationnote,
            r.updated_at AS last_updated,
            r.date_completed,
            r.photo_date,
            r.photos,
            r.photo_url
           FROM prod_gnc_field_jobs_y_grading r
          WHERE (r.record_kind = ANY (ARRAY['REQUEST_PENDING'::text, 'REQUEST_COMPLETED'::text])) AND NOT (EXISTS ( SELECT 1
                   FROM prod_gnc_inventory_master i
                  WHERE i.source_record_kind = 'DRIVE'::text AND i.warehouse_id = r.warehouse_id AND i.itemcode = r.itemcode AND i.locationcode = r.locationcode))
        UNION ALL
         SELECT 'suspend'::text AS note_source, r.unique_id,
            r.warehouse_id,
            r.itemcode,
            r.locationcode,
            r.lotcode,
            r.dock_spec AS spec,
            r.dock_caliper AS caliper,
            r.match,
            r.loc_match_qty,
            r.av_note,
            r.pick_note,
            r.sales_note AS comments,
            r.photo_link,
            r.photo_name,
            NULL::text AS locationnote,
            r.last_updated,
            r.date_completed,
            r.photo_date,
            r.photos,
            r.photo_url
           FROM prod_gnc_soc_orders_reserves r
          WHERE r.record_kind = 'ORDER'::text AND NULLIF(btrim(r.suspend), ''::text) IS NOT NULL AND NOT (EXISTS ( SELECT 1
                   FROM prod_gnc_inventory_master i
                  WHERE i.source_record_kind = 'DRIVE'::text AND i.warehouse_id = r.warehouse_id AND i.itemcode = r.itemcode AND i.locationcode = r.locationcode))
), bounded_native AS (
    SELECT page.*
    FROM (VALUES ('inventory'), ('REQUEST_PENDING'), ('REQUEST_COMPLETED'), ('suspend')) AS source(kind)
    CROSS JOIN LATERAL (
        (
            SELECT n.*
            FROM native_notes n
            WHERE p_items IS NULL
              AND source.kind <> 'REQUEST_COMPLETED'
              AND n.note_source = source.kind
              AND n.warehouse_id = p_farm
              AND n.unique_id > p_after
            ORDER BY n.unique_id
            LIMIT greatest(1, least(coalesce(p_limit, 500), 500))
        )
        UNION ALL
        (
            SELECT n.*
            FROM native_notes n
            WHERE p_items IS NOT NULL
              AND n.note_source = source.kind
              AND n.warehouse_id = p_farm
              AND n.unique_id > p_after
              AND n.itemcode = ANY (p_items)
            ORDER BY n.unique_id
            LIMIT greatest(1, least(coalesce(p_limit, 500), 500))
        )
    ) AS page
)
SELECT evidence.*
FROM (
SELECT native_notes.unique_id,
    native_notes.warehouse_id,
    native_notes.itemcode,
    native_notes.locationcode,
    native_notes.lotcode,
    native_notes.spec,
    native_notes.caliper,
    native_notes.match,
    native_notes.loc_match_qty,
    native_notes.av_note,
    native_notes.pick_note,
    native_notes.comments,
    native_notes.photo_link,
    native_notes.photo_name,
    native_notes.locationnote,
    native_notes.last_updated,
    native_notes.date_completed,
    native_notes.photo_date,
    native_notes.photos,
    native_notes.photo_url
   FROM bounded_native AS native_notes
UNION ALL
 (SELECT h.unique_id,
    '10-PH'::text::prod_gnc_warehouse AS warehouse_id,
    h.itemcode,
    h.locationcode,
    h.lotcode,
    h.spec,
    h.caliper,
    h.loc_match_pct::text AS match,
    NULL::text AS loc_match_qty,
    h.av_note,
    h.pick_note,
    h.sales_note AS comments,
    h.photo_link,
    h.photo_name,
    NULL::text AS locationnote,
    h.updated_at AS last_updated,
    h.completed_at AS date_completed,
    to_char(h.photo_date, 'MM/DD/YY'::text) AS photo_date,
    h.photos,
    h.photo_url
   FROM prod_agmetric_location_note_history h
  WHERE p_farm = '10-PH'::public.prod_gnc_warehouse
    AND h.unique_id > p_after
    AND (p_items IS NULL OR h.itemcode = ANY (p_items))
    AND NOT (EXISTS ( SELECT
           FROM native_notes n
          WHERE n.unique_id = h.unique_id OFFSET 0))
   ORDER BY h.unique_id
   LIMIT greatest(1, least(coalesce(p_limit, 500), 500)))
) AS evidence
WHERE cardinality(COALESCE(p_items, ARRAY[]::text[])) <= 32
ORDER BY evidence.unique_id
LIMIT greatest(1, least(coalesce(p_limit, 500), 500));
$read$;

REVOKE ALL ON FUNCTION public.prod_gnc_read_location_note_page_v1(public.prod_gnc_warehouse, text, integer, text[])
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prod_gnc_read_location_note_page_v1(public.prod_gnc_warehouse, text, integer, text[])
    TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
