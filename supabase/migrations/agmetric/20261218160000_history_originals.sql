BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL search_path=pg_catalog;

ALTER TABLE prod_private.prod_photo_archive_work
  ADD COLUMN history_id uuid,
  ADD COLUMN history_version text,
  ADD COLUMN prior_copy boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT prod_photo_archive_work_invalid_reason_check,
  ADD CONSTRAINT prod_photo_archive_work_invalid_reason_check CHECK (
    (history_id IS NULL AND invalid_reason IN ('expired_10d','loc_photo_match_zero','replaced_or_deleted'))
    OR (history_id IS NOT NULL AND invalid_reason='history_only' AND history_version IS NOT NULL));

CREATE VIEW prod_private.history_photo_sources WITH (security_invoker=true) AS
SELECT concat_ws(',',photo_url,photo_link,photos,flyer_photo_link,dock_photo_link) AS links
  FROM public.prod_gnc_inventory_master
UNION ALL SELECT concat_ws(',',photo_url,photo_link,photos,flyer_photo_link,dock_photo_link) FROM public.ph_master_inventory
UNION ALL SELECT concat_ws(',',photo_url,photo_link,photos,flyer_photo_link,dock_photo_link) FROM public.prod_ph_master_inventory
UNION ALL SELECT concat_ws(',',photo_url,photo_link,photos,flyer_photo_link,dock_photo_link) FROM public.prod_gnc_soc_orders_reserves
UNION ALL SELECT concat_ws(',',photo_url,photo_link,photos,flyer_photo_link,dock_photo_link) FROM public.ph_soc_master
UNION ALL SELECT concat_ws(',',photo_link,flyer_photo_link,dock_photo_link) FROM public.ph_reserves
UNION ALL SELECT concat_ws(',',photo_link,flyer_photo_link,dock_photo_link) FROM public.prod_ph_reserves
UNION ALL SELECT concat_ws(',',photo_url,photo_link,photos,req_photo_link,evidence,snapshot,source_snapshot)
  FROM public.prod_gnc_field_jobs_y_grading WHERE record_kind IS DISTINCT FROM 'REQUEST_COMPLETED'
UNION ALL SELECT concat_ws(',',photos,photo_url,req_photo_link,source_snapshot) FROM public.ph_requests_pending
UNION ALL SELECT concat_ws(',',photos,photo_url,req_photo_link,source_snapshot) FROM public.prod_ph_requests_pending
UNION ALL SELECT concat_ws(',',photos,photo_url,photo_link,flyer_photo_link,dock_photo_link) FROM public.ph_active_suspend
UNION ALL SELECT concat_ws(',',photos,photo_url,photo_link,flyer_photo_link,dock_photo_link) FROM public.prod_ph_active_suspend
UNION ALL SELECT concat_ws(',',photo_link,flyer_photo_link,dock_photo_link) FROM public.ph_soc_suspend_tag_rows
UNION ALL SELECT concat_ws(',',photos,photo_url,photo_link) FROM public.ph_location_sales_notes
UNION ALL SELECT concat_ws(',',photos,photo_url,photo_link) FROM public.prod_ph_location_sales_notes
UNION ALL SELECT concat_ws(',',flyer_photo_link,snapshot) FROM public.ph_flyer_folder_rows
UNION ALL SELECT concat_ws(',',flyer_photo_link,snapshot) FROM public.prod_ph_flyer_folder_rows
UNION ALL SELECT concat_ws(',',flyer_photo_link,snapshot) FROM public.ph_active_flyer
UNION ALL SELECT snapshot::text FROM public.prod_gnc_flyer_folder_items
UNION ALL SELECT concat_ws(',',source_photo_link,issue_photo_link) FROM public.ph_dock_issue_status
UNION ALL SELECT concat_ws(',',source_photo_link,issue_photo_link) FROM public.prod_ph_dock_issue_status
UNION ALL SELECT preship_photos::text FROM public.prod_ph_rep_dock_order_vault
UNION ALL SELECT preship_photos::text FROM public.prod_ph_customer_credit_claims
UNION ALL SELECT photo_link FROM public.ph_sales_office
UNION ALL SELECT photo_link FROM public.prod_ph_sales_office
UNION ALL SELECT concat_ws(',',credit_photo_link,request_photo_link) FROM public.ph_sales_credit_requests
UNION ALL SELECT concat_ws(',',credit_photo_link,request_photo_link) FROM public.prod_ph_sales_credit_requests
UNION ALL SELECT photo_url FROM public.prod_plant_health_diagnostics_queue
UNION ALL SELECT photos::text FROM public.prod_grower_inspections
UNION ALL SELECT eval_photo_urls::text FROM public.prod_eval_grower_notes
UNION ALL SELECT concat_ws(',',origin_snapshot,evidence_draft,submitted_evidence) FROM public.ph_eval_work
UNION ALL SELECT concat_ws(',',origin_snapshot,evidence_draft,submitted_evidence) FROM public.prod_ph_eval_work
UNION ALL SELECT concat_ws(',',origin_snapshot,evidence_draft,submitted_evidence) FROM public.ph_eval_work_origin_rows
UNION ALL SELECT concat_ws(',',origin_snapshot,evidence_draft,submitted_evidence) FROM public.prod_ph_eval_work_origin_rows
UNION ALL SELECT concat_ws(',',result_photo_link,selected_photo_link,original_photo_link) FROM public.ph_av_option_eval_requests
UNION ALL SELECT concat_ws(',',photos,photo_url,req_photo_link) FROM public.ph_active_location_moves
UNION ALL SELECT photo_link FROM public.ph_take_back_queue
UNION ALL SELECT inspection_photo_paths::text FROM public.prod_gnc_fulfillment_work
UNION ALL SELECT concat_ws(',',photo_url,photo_link,photos,req_photo_link,source_snapshot,snapshot)
  FROM public.ph_eval_work_history WHERE photo_expires_at>=now();

-- The stable token also identifies signed URLs, encoded spaces and companion thumbnails.
CREATE FUNCTION prod_private.history_token(path text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
  SELECT substring(split_part(path,'/',-1) FROM '([a-f0-9]{64}|[0-9]{13})')
  WHERE path ~ '^([0-9]{4}-[0-9]{2}-[0-9]{2}/[A-Za-z0-9_. -]+|(?:drive-evidence/[a-f0-9]+/)?v2/[a-f0-9]{64})[.](jpg|jpeg|png|webp)$'
$$;

CREATE VIEW prod_private.history_originals WITH (security_invoker=true) AS
WITH protected AS MATERIALIZED (
  SELECT DISTINCT lower(m[1]) AS token FROM prod_private.history_photo_sources
  CROSS JOIN LATERAL regexp_matches(links,'([a-fA-F0-9]{64}|[0-9]{13})','g') m
), candidates AS MATERIALIZED (
  SELECT a.*,prod_private.history_token(a.path) token FROM public.ph_photo_history_assets a
  WHERE a.storage_available AND a.photo_at<prod_private.archive_cutoff()
)
SELECT a.id,a.bucket,a.path,a.itemcode,a.contsize,a.commonname,a.locationcode,a.lotcode,a.photo_at,
  'https://kzrnyjsosryejjejliii.supabase.co/storage/v1/object/public/'||a.bucket||'/'||a.path AS url,
  o.version,(o.metadata->>'size')::bigint AS bytes,
  j.drive_folder_id,j.drive_file_name,j.drive_file_id,j.sha256,j.verified_at
FROM candidates a
JOIN storage.objects o ON o.bucket_id=a.bucket AND o.name=a.path
LEFT JOIN public.ph_photo_archive_jobs j ON j.source_bucket=a.bucket AND j.source_path=a.path
WHERE a.bucket IN ('request_photos','location_sales_notes_photos','season_sales_notes_photos','flyer_photos')
  AND a.storage_available AND a.photo_at<prod_private.archive_cutoff()
  AND o.version IS NOT NULL AND (o.metadata->>'size')::bigint BETWEEN 1 AND 20971520
  AND a.token IS NOT NULL AND a.token NOT IN (SELECT p.token FROM protected p)
  AND ((j.source_path IS NULL AND a.drive_file_id IS NULL)
    OR (j.status='quarantined' AND j.quarantine_until<=now() AND j.verified_at>=o.updated_at
      AND j.verified_at<=now()-interval '1 hour' AND j.drive_file_id=a.drive_file_id
      AND j.drive_folder_id IS NOT NULL AND j.drive_file_name IS NOT NULL
      AND j.sha256=prod_private.history_token(a.path) AND j.source_size=(o.metadata->>'size')::bigint));

CREATE FUNCTION prod_private.queue_history_originals(after_id uuid, batch_size integer)
RETURNS TABLE(last_id uuid,queued bigint,bytes numeric) LANGUAGE sql SET search_path='' AS $$
  WITH batch AS MATERIALIZED (
    SELECT h.* FROM prod_private.history_originals h
    WHERE h.id>after_id AND NOT EXISTS (SELECT FROM prod_private.prod_photo_archive_work w
      WHERE w.storage_bucket=h.bucket AND w.storage_path=h.path)
    ORDER BY h.id LIMIT greatest(1,least(batch_size,500))
  ), inserted AS (
    INSERT INTO prod_private.prod_photo_archive_work
      (history_id,history_version,source_url,object_path,storage_bucket,storage_path,itemcode,contsize,
       commonname,locationcode,lotcode,photo_taken_at,photo_taken_date,invalid_reason,status,retry_at,
       prior_copy,reserved_drive_id,drive_file_id,drive_url,drive_folder_id,drive_file_name,
       verified_at,archived_at,content_bytes,content_sha256)
    SELECT id,version,url,CASE WHEN bucket='request_photos' THEN path ELSE bucket||'/'||path END,bucket,path,
      itemcode,contsize,commonname,locationcode,lotcode,photo_at,(photo_at AT TIME ZONE 'America/Chicago')::date,
      'history_only',CASE WHEN verified_at IS NULL THEN 'pending' ELSE 'archived' END,
      coalesce(verified_at,now()),verified_at IS NOT NULL,drive_file_id,drive_file_id,
      'https://drive.google.com/file/d/'||drive_file_id||'/view',drive_folder_id,drive_file_name,
      verified_at,verified_at,CASE WHEN verified_at IS NOT NULL THEN b.bytes END,sha256
    FROM batch b ON CONFLICT DO NOTHING RETURNING history_id
  )
  SELECT (SELECT id FROM batch ORDER BY id DESC LIMIT 1),count(*),sum(b.bytes)
  FROM inserted JOIN batch b ON b.id=history_id
$$;

ALTER FUNCTION prod_private.archive_has_reference(prod_private.prod_photo_archive_work)
  RENAME TO archive_operational_reference;

CREATE FUNCTION prod_private.archive_has_reference(j prod_private.prod_photo_archive_work)
RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE token text:=prod_private.history_token(j.storage_path);
BEGIN
  IF j.history_id IS NULL THEN
    RETURN EXISTS (SELECT FROM public.ph_photo_history_assets a WHERE a.bucket=j.storage_bucket AND a.path=j.storage_path)
      OR prod_private.archive_operational_reference(j);
  END IF;
  RETURN token IS NULL OR j.source_url IS DISTINCT FROM
    'https://kzrnyjsosryejjejliii.supabase.co/storage/v1/object/public/'||j.storage_bucket||'/'||j.storage_path
    OR NOT EXISTS (
      SELECT FROM public.ph_photo_history_assets a JOIN storage.objects o ON o.bucket_id=a.bucket AND o.name=a.path
      WHERE a.id=j.history_id AND a.path=j.storage_path AND a.bucket=j.storage_bucket AND a.storage_available
        AND a.bucket IN ('request_photos','location_sales_notes_photos','season_sales_notes_photos','flyer_photos')
        AND a.photo_at<prod_private.archive_cutoff() AND o.version=j.history_version
        AND (a.drive_file_id IS NULL OR a.drive_file_id=j.drive_file_id))
    OR EXISTS (SELECT FROM public.ph_photo_archive_jobs p WHERE p.source_bucket=j.storage_bucket
      AND p.source_path=j.storage_path AND (p.quarantine_until IS NULL OR p.quarantine_until>now()
        OR p.drive_file_id IS DISTINCT FROM j.drive_file_id))
    OR EXISTS (SELECT FROM prod_private.history_photo_sources WHERE strpos(lower(links),token)>0);
END $$;

-- Mature quarantines and live operational retries precede the cold backlog.
DO $$
DECLARE fn text:=pg_get_functiondef('public.prod_claim_photo_archive_queue()'::regprocedure);
  ordering text:='ORDER BY w.retry_at,w.queued_at,w.id';
BEGIN
  IF strpos(fn,ordering)=0 THEN RAISE EXCEPTION 'Archive ordering changed'; END IF;
  EXECUTE replace(fn,ordering,'ORDER BY (w.history_id IS NOT NULL AND w.archived_at IS NULL),w.retry_at,w.queued_at,w.id');
END $$;

-- Keep the deployed lease and retry protocol. Dated originals get their digest from the bytes.
DO $$
DECLARE fn text:=pg_get_functiondef('public.prod_gnc_verify_photo_archive(uuid,uuid,text,text,bigint)'::regprocedure);
  old_test text:=$test$j.storage_path NOT LIKE '%/'||p_sha||'.%'$test$;
BEGIN
  IF strpos(fn,old_test)=0 THEN RAISE EXCEPTION 'Archive verifier changed'; END IF;
  EXECUTE replace(fn,old_test,'(j.history_id IS NULL AND '||old_test||')');
END $$;

ALTER FUNCTION prod_private.archive_finish(prod_private.prod_photo_archive_work,jsonb)
  RENAME TO archive_finish_verified;

CREATE FUNCTION prod_private.archive_finish(j prod_private.prod_photo_archive_work,receipt jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF j.history_id IS NOT NULL AND (receipt->>'removed') IS DISTINCT FROM 'true' THEN
    IF j.content_sha256 !~ '^[a-f0-9]{64}$' OR j.verified_at IS NULL
       OR j.reserved_drive_id IS DISTINCT FROM j.drive_file_id
       OR prod_private.archive_has_reference(j) IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'History source no longer eligible';
    END IF;
    UPDATE public.ph_photo_history_assets SET drive_file_id=j.drive_file_id
      WHERE id=j.history_id AND storage_available AND bucket=j.storage_bucket AND path=j.storage_path
        AND (drive_file_id IS NULL OR drive_file_id=j.drive_file_id);
    IF NOT FOUND THEN RAISE EXCEPTION 'History identity changed'; END IF;
  END IF;
  result:=prod_private.archive_finish_verified(j,receipt);
  RETURN result;
END $$;

-- Storage API remains the only deletion transport. Recheck in the same transaction as physical retirement.
CREATE OR REPLACE FUNCTION private.protect_historical_photo_object_v2366()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET lock_timeout='2s' AS $$
DECLARE j prod_private.prod_photo_archive_work;
BEGIN
  IF NOT EXISTS (SELECT FROM public.ph_photo_history_assets a WHERE a.bucket=OLD.bucket_id AND a.path=OLD.name)
    AND NOT EXISTS (SELECT FROM prod_private.prod_photo_archive_work w
      WHERE w.storage_bucket=OLD.bucket_id AND w.storage_path=OLD.name AND w.history_id IS NOT NULL) THEN
    RETURN OLD;
  END IF;
  SELECT * INTO j FROM prod_private.prod_photo_archive_work w
    WHERE w.storage_bucket=OLD.bucket_id AND w.storage_path=OLD.name AND w.history_id IS NOT NULL
      AND w.history_version=OLD.version AND w.status='archived' AND w.storage_deleted_at IS NULL
      AND w.lease IS NOT NULL AND w.lease_until>clock_timestamp()
      AND w.removal_ready_at>=w.lease_until-interval '5 minutes'
      AND w.archived_at<=now()-interval '1 hour' AND w.verified_at>=OLD.updated_at
      AND w.drive_file_id=w.reserved_drive_id AND w.drive_folder_id IS NOT NULL AND w.drive_file_name IS NOT NULL
      AND w.drive_url='https://drive.google.com/file/d/'||w.drive_file_id||'/view'
      AND w.content_sha256 ~ '^[0-9a-f]{64}$' AND w.content_bytes=(OLD.metadata->>'size')::bigint
    FOR UPDATE;
  IF NOT FOUND OR prod_private.archive_has_reference(j) IS DISTINCT FROM false THEN
    RAISE EXCEPTION USING errcode='42501',message='HISTORICAL_PHOTO_RETENTION_PROTECTED';
  END IF;
  UPDATE public.ph_photo_history_assets SET storage_available=false,indexed_at=now()
    WHERE id=j.history_id AND bucket=OLD.bucket_id AND path=OLD.name AND drive_file_id=j.drive_file_id
      AND storage_available;
  IF NOT FOUND OR EXISTS (SELECT FROM public.ph_photo_history_assets a WHERE a.bucket=OLD.bucket_id
    AND a.path=OLD.name AND a.id<>j.history_id) THEN RAISE EXCEPTION 'History metadata mismatch'; END IF;
  RETURN OLD;
END $$;

-- The historical viewer already renders Drive links. Only change its historical URL projection.
DO $$
DECLARE fn text:=pg_get_functiondef('private.drive_read_page_31203(text,text,int,int)'::regprocedure);
  link text:=$link$'https://kzrnyjsosryejjejliii.supabase.co/storage/v1/object/public/'||bucket||'/'||path$link$;
  fields text:='select bucket,path,photo_at from public.ph_photo_history_assets';
BEGIN
  IF strpos(fn,link)=0 OR strpos(fn,fields)=0 THEN RAISE EXCEPTION 'Historical links changed'; END IF;
  fn:=replace(fn,fields,'select bucket,path,photo_at,storage_available,drive_file_id from public.ph_photo_history_assets');
  EXECUTE replace(fn,link,$case$CASE WHEN NOT storage_available AND drive_file_id IS NOT NULL
    THEN 'https://drive.google.com/file/d/'||drive_file_id||'/view' ELSE $case$||link||' END');
END $$;

REVOKE ALL ON prod_private.history_originals,prod_private.history_photo_sources FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION prod_private.queue_history_originals(uuid,integer),prod_private.history_token(text),
  prod_private.archive_finish(prod_private.prod_photo_archive_work,jsonb),
  prod_private.archive_has_reference(prod_private.prod_photo_archive_work),
  private.protect_historical_photo_object_v2366() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
