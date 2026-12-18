-- Disposable PostgreSQL 15 only. Load the installed claim definition and apply
-- the batch admission migration to the isolated work table before this test.
BEGIN;
SET LOCAL statement_timeout = '5s';
INSERT INTO storage.objects(bucket_id,name,metadata)
SELECT 'request_photos','v2/'||repeat(n::text,64)||'.jpg','{"size":14}'::jsonb
FROM generate_series(1,9) n;
INSERT INTO prod_private.prod_photo_archive_work(storage_bucket,storage_path,retry_at)
SELECT bucket_id,name,now()-interval '5 minutes' FROM storage.objects;

DO $test$
DECLARE
  batch jsonb;
BEGIN
  batch := public.prod_claim_photo_archive_queue();
  ASSERT jsonb_array_length(batch)=4;
  ASSERT public.prod_claim_photo_archive_queue()='[]'::jsonb, 'overlapping batch';
  ASSERT (SELECT sum(attempts) FROM prod_private.prod_photo_archive_work)=4;
  UPDATE prod_private.prod_photo_archive_work SET lease_until=now()-interval '1 second'
    WHERE lease IS NOT NULL;
  ASSERT jsonb_array_length(public.prod_claim_photo_archive_queue())=4, 'expired lease blocked';
  UPDATE prod_private.prod_photo_archive_work SET storage_deleted_at=now() WHERE lease IS NOT NULL;
  batch := public.prod_claim_photo_archive_queue();
  ASSERT jsonb_array_length(batch) BETWEEN 1 AND 4, 'completed work blocked admission';
  ASSERT NOT EXISTS (
    SELECT FROM jsonb_array_elements(batch) b WHERE b->>'storage_deleted_at' IS NOT NULL
  );
END $test$;
ROLLBACK;
