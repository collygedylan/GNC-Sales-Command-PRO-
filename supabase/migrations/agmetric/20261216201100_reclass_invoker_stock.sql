BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';

-- Synthetic destination IDs are minted as split-<command>-<source>.
-- Keep the invoker projection within existing column grants.
DO $fix$
DECLARE
  body text := pg_get_viewdef('prod_private.prod_shear_base_inventory'::regclass,true);
BEGIN
  body := replace(body, '(r.source_row ->> ''split_command''::text) IS NULL',
    'r.unique_id NOT LIKE ''split-%''');
  body := replace(body, '(i.source_row ->> ''split_command''::text) IS NOT NULL',
    'i.unique_id LIKE ''split-%''');
  IF strpos(body,'split_command') > 0 OR regexp_count(body,'split-%') <> 7 THEN
    RAISE EXCEPTION 'Unexpected split identity projection';
  END IF;
  EXECUTE 'CREATE OR REPLACE VIEW prod_private.prod_shear_base_inventory WITH (security_invoker=true) AS ' || body;
END
$fix$;
COMMIT;
