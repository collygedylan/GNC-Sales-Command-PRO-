BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;

-- Keep the installed inventory, evidence and diagnostic guards at the second scan.
ALTER FUNCTION prod_private.archive_has_reference(prod_private.prod_photo_archive_work)
  RENAME TO archive_has_base_reference;

CREATE FUNCTION prod_private.archive_has_reference(j prod_private.prod_photo_archive_work)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE hash text;
BEGIN
  hash := substring(j.storage_path FROM '^(?:drive-evidence/[a-f0-9]+/)?v2/([a-f0-9]{64})[.](?:jpe?g|webp|png)$');
  IF hash IS NULL OR j.storage_bucket NOT IN ('request_photos','location_sales_notes_photos')
     OR j.source_url IS DISTINCT FROM
       'https://kzrnyjsosryejjejliii.supabase.co/storage/v1/object/public/'||j.storage_bucket||'/'||j.storage_path
     OR prod_private.archive_has_base_reference(j) IS DISTINCT FROM false THEN
    RETURN true;
  END IF;
  -- Match the digest across original, thumbnail, escaped and signed URLs.
  RETURN EXISTS (
    SELECT FROM public.prod_gnc_inventory_master i
      WHERE strpos(concat_ws(',',i.photo_url,i.photos,i.photo_link,i.flyer_photo_link,i.dock_photo_link),hash)>0
    UNION ALL SELECT FROM public.ph_master_inventory i
      WHERE strpos(concat_ws(',',i.photo_url,i.photos,i.photo_link,i.flyer_photo_link,i.dock_photo_link),hash)>0
    UNION ALL SELECT FROM public.prod_gnc_field_jobs_y_grading r
      WHERE r.record_kind IS DISTINCT FROM 'REQUEST_COMPLETED'
        AND strpos(concat_ws(',',r.req_photo_link,r.snapshot,r.source_snapshot,r.evidence,r.photos,r.photo_link,r.photo_url),hash)>0
    UNION ALL SELECT FROM public.ph_requests_pending r
      WHERE strpos(concat_ws(',',r.req_photo_link,r.source_snapshot,r.photos,r.photo_url),hash)>0
    UNION ALL SELECT FROM public.prod_gnc_soc_orders_reserves s
      WHERE strpos(concat_ws(',',s.photo_url,s.photo_link,s.photos,s.flyer_photo_link,s.dock_photo_link),hash)>0
    UNION ALL SELECT FROM public.prod_ph_flyer_folder_rows f WHERE strpos(concat_ws(',',f.flyer_photo_link,f.snapshot),hash)>0
    UNION ALL SELECT FROM public.ph_flyer_folder_rows f WHERE strpos(concat_ws(',',f.flyer_photo_link,f.snapshot),hash)>0
    UNION ALL SELECT FROM public.prod_ph_location_sales_notes n WHERE strpos(concat_ws(',',n.photo_url,n.photos,n.photo_link),hash)>0
    UNION ALL SELECT FROM public.ph_location_sales_notes n WHERE strpos(concat_ws(',',n.photo_url,n.photos,n.photo_link),hash)>0
    UNION ALL SELECT FROM public.prod_ph_dock_issue_status d WHERE strpos(concat_ws(',',d.source_photo_link,d.issue_photo_link),hash)>0
    UNION ALL SELECT FROM public.ph_dock_issue_status d WHERE strpos(concat_ws(',',d.source_photo_link,d.issue_photo_link),hash)>0
    UNION ALL SELECT FROM public.prod_ph_sales_office s WHERE strpos(s.photo_link,hash)>0
    UNION ALL SELECT FROM public.ph_sales_office s WHERE strpos(s.photo_link,hash)>0
    UNION ALL SELECT FROM public.prod_ph_requests_pending r
      WHERE strpos(concat_ws(',',r.req_photo_link,r.source_snapshot,r.photos,r.photo_url),hash)>0
    UNION ALL SELECT FROM public.ph_soc_master s
      WHERE strpos(concat_ws(',',s.photo_url,s.photo_link,s.photos,s.flyer_photo_link,s.dock_photo_link),hash)>0
    UNION ALL SELECT FROM public.ph_reserves r WHERE strpos(concat_ws(',',r.photo_link,r.dock_photo_link,r.flyer_photo_link),hash)>0
    UNION ALL SELECT FROM public.prod_ph_reserves r WHERE strpos(concat_ws(',',r.photo_link,r.dock_photo_link,r.flyer_photo_link),hash)>0
    UNION ALL SELECT FROM public.prod_ph_rep_dock_order_vault v WHERE strpos(v.preship_photos::text,hash)>0
    UNION ALL SELECT FROM public.prod_ph_sales_credit_requests c WHERE strpos(concat_ws(',',c.credit_photo_link,c.request_photo_link),hash)>0
    UNION ALL SELECT FROM public.ph_sales_credit_requests c WHERE strpos(concat_ws(',',c.credit_photo_link,c.request_photo_link),hash)>0
    UNION ALL SELECT FROM public.prod_plant_health_diagnostics_queue d WHERE strpos(d.photo_url,hash)>0
    UNION ALL SELECT FROM public.prod_grower_inspections g WHERE strpos(g.photos::text,hash)>0
    UNION ALL SELECT FROM public.prod_eval_grower_notes e WHERE strpos(e.eval_photo_urls::text,hash)>0
  );
END $$;

REVOKE ALL ON FUNCTION prod_private.archive_has_reference(prod_private.prod_photo_archive_work)
  FROM PUBLIC, anon, authenticated, service_role;

-- Replace the previous multi-object HTTP operation with a single leased receipt.
-- Only Apps Script issues the Storage API call. A timeout is never a deletion receipt.
CREATE OR REPLACE FUNCTION prod_private.archive_finish(j prod_private.prod_photo_archive_work,receipt jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE confirming boolean := receipt->>'removed' IS NOT DISTINCT FROM 'true';
BEGIN
  IF j.archived_at IS NOT NULL AND (j.drive_folder_id,j.drive_file_name)
     IS DISTINCT FROM (receipt->>'folder',receipt->>'name') THEN
    RAISE EXCEPTION 'Archive identity changed';
  END IF;
  IF confirming THEN
    IF j.removal_ready_at IS NULL OR j.archived_at IS NULL OR j.removal_ready_at<j.lease_until-interval '5 minutes'
       OR EXISTS (SELECT FROM storage.objects WHERE bucket_id=j.storage_bucket AND name=j.storage_path) THEN
      RAISE EXCEPTION 'Storage retirement not confirmed';
    END IF;
  ELSIF j.archived_at<=now()-interval '1 hour' AND j.verified_at IS NOT NULL
      AND j.drive_file_id=j.reserved_drive_id AND j.content_bytes>0
      AND j.lease_until>clock_timestamp()+interval '30 seconds'
      AND EXISTS (SELECT FROM storage.objects o WHERE o.bucket_id=j.storage_bucket AND o.name=j.storage_path
        AND o.updated_at<=j.verified_at AND (o.metadata->>'size')::bigint=j.content_bytes)
      AND NOT prod_private.archive_has_reference(j) THEN
    UPDATE prod_private.prod_photo_archive_work SET removal_ready_at=clock_timestamp()
      WHERE id=j.id AND lease=j.lease AND storage_deleted_at IS NULL RETURNING * INTO STRICT j;
    RETURN to_jsonb(j)||jsonb_build_object('removal_authorized',true);
  END IF;
  UPDATE prod_private.prod_photo_archive_work SET
    drive_folder_id=receipt->>'folder',drive_file_name=receipt->>'name',
    status='archived',archived_at=coalesce(archived_at,now()),retry_at=now()+interval '1 hour',
    storage_deleted_at=CASE WHEN confirming THEN clock_timestamp() ELSE storage_deleted_at END,
    last_error=NULL,lease=NULL,lease_until=NULL
    WHERE id=j.id AND lease=j.lease RETURNING * INTO STRICT j;
  RETURN to_jsonb(j);
END $$;
REVOKE ALL ON FUNCTION prod_private.archive_finish(prod_private.prod_photo_archive_work,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION prod_private.archive_remove(prod_private.prod_photo_archive_work);

CREATE OR REPLACE FUNCTION public.prod_claim_photo_archive_queue()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '2s' AS $$
DECLARE batch jsonb;
BEGIN
  PERFORM prod_private.archive_sweep();
  WITH ready AS MATERIALIZED (
    SELECT w AS job, (o.metadata->>'size')::bigint AS bytes, o.updated_at AS changed
    FROM prod_private.prod_photo_archive_work w
    LEFT JOIN storage.objects o ON o.bucket_id=w.storage_bucket AND o.name=w.storage_path
    WHERE w.storage_path IS NOT NULL AND w.storage_deleted_at IS NULL AND w.retry_at<=now()
      AND (w.lease_until IS NULL OR w.lease_until<=now())
    ORDER BY w.retry_at,w.queued_at,w.id LIMIT 4 FOR UPDATE OF w SKIP LOCKED
  ), checked AS MATERIALIZED (
    SELECT (job).id,bytes,coalesce(bytes BETWEEN 1 AND 20971520 AND changed IS NOT NULL
      AND ((job).archived_at IS NULL OR (changed<=(job).verified_at AND bytes=(job).content_bytes))
      AND NOT prod_private.archive_has_reference(job),false) AS eligible FROM ready
  ), deferred AS (
    UPDATE prod_private.prod_photo_archive_work w SET retry_at=now()+interval '1 day',lease=NULL,lease_until=NULL
    FROM checked c WHERE w.id=c.id AND NOT c.eligible
  ), jobs AS (
    UPDATE prod_private.prod_photo_archive_work w SET lease=gen_random_uuid(),lease_until=now()+interval '5 minutes',
      removal_ready_at=NULL,
      attempts=attempts+1,status=CASE WHEN archived_at IS NULL THEN 'processing' ELSE 'archived' END
    FROM checked c WHERE w.id=c.id AND c.eligible RETURNING w AS job,c.bytes
  )
  SELECT jsonb_agg(to_jsonb(job)||jsonb_build_object('reference_clear',true,'source_bytes',bytes)) INTO batch FROM jobs;
  RETURN batch;
END $$;
COMMIT;
