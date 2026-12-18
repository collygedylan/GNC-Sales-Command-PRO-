BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;

-- A web kick and a clock tick can have different LockService user scopes.
-- Serialize admission and cap outstanding work at one four-object lease batch.
DO $migration$
DECLARE
  target regprocedure := 'public.prod_claim_photo_archive_queue()'::regprocedure;
  prior text := pg_get_functiondef(target);
  anchor text := '  PERFORM prod_private.archive_sweep();';
  admission text := $guard$  IF NOT pg_catalog.pg_try_advisory_xact_lock(31211, 1) THEN
    RETURN '[]'::jsonb;
  END IF;
  IF EXISTS (
    SELECT FROM prod_private.prod_photo_archive_work w
    WHERE w.storage_path IS NOT NULL AND w.storage_deleted_at IS NULL
      AND w.lease IS NOT NULL AND w.lease_until > now()
  ) THEN
    RETURN '[]'::jsonb;
  END IF;
$guard$;
BEGIN
  IF strpos(prior,admission || anchor)>0 THEN
    RETURN;
  END IF;
  IF md5(prior)<>'19aa18cd834b7460db8e662694fddbb4' OR strpos(prior,anchor)=0 THEN
    RAISE EXCEPTION 'Unexpected photo queue claim contract';
  END IF;
  EXECUTE replace(prior,anchor,admission || anchor);
  IF replace(pg_get_functiondef(target),admission,'') IS DISTINCT FROM prior THEN
    RAISE EXCEPTION 'Archive eligibility changed outside batch admission';
  END IF;
END $migration$;
COMMIT;
