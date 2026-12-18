-- Execute after applying the migration inside a transaction, then roll back.
DO $test$
DECLARE
  actor uuid:=(SELECT auth_user_id FROM public.prod_gnc_00_core_users WHERE username='dylan_collyge');
  uid uuid;
  target text;
  current_status jsonb;
  gone jsonb;
  recipients jsonb;
  token text;
  rev bigint;
  verified integer:=0;
BEGIN
  IF has_function_privilege('anon','public.prod_set_item_inquiry_coverage_v1(boolean,text,bigint,text)','execute')
    OR has_function_privilege('authenticated','public.prod_manager_table_management_v2397(uuid,text,text,jsonb)','execute')
    OR has_function_privilege('anon','public.prod_get_item_inquiry_coverage_v1()','execute') THEN
    RAISE EXCEPTION 'Incorrect coverage grant';
  END IF;
  PERFORM set_config('request.jwt.claim.role','service_role',true);
  IF jsonb_array_length(public.prod_manager_table_management_v2397(actor,'users','inquiry-coverage')->'rows')<>6
    OR public.prod_manager_table_management_v2397(actor,'read','inquiry-coverage')->>'ok'<>'true' THEN
    RAISE EXCEPTION 'Manager reads failed';
  END IF;
  PERFORM set_config('request.jwt.claim.role','authenticated',true);
  SELECT auth_user_id INTO uid FROM public.prod_gnc_00_core_users WHERE role='eval' AND disabled_at IS NULL LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub',uid::text,true);
  BEGIN
    PERFORM public.prod_set_item_inquiry_coverage_v1(true,'chris_fisher',1,gen_random_uuid()::text);
    RAISE EXCEPTION 'Accepted unauthorized actor';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  current_status:=public.prod_get_item_inquiry_coverage_v1();
  IF current_status->>'sharonAway'<>'false' THEN RAISE EXCEPTION 'Precondition changed'; END IF;
  rev:=(current_status->>'revision')::bigint;
  BEGIN
    PERFORM public.prod_set_item_inquiry_coverage_v1(true,'sunday_ellis',rev,gen_random_uuid()::text);
    RAISE EXCEPTION 'Accepted non-Inventory mailbox';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  FOR target IN SELECT username FROM prod_private.prod_inquiry_inventory() LOOP
    token:=gen_random_uuid()::text;
    gone:=public.prod_set_item_inquiry_coverage_v1(true,target,rev,token);
    recipients:=prod_private.prod_block_walk_recipients('dylan_collyge');
    IF gone->>'backupUser' IS DISTINCT FROM target OR gone->>'sharonAway'<>'true'
      OR NOT recipients @> jsonb_build_array(jsonb_build_object('username',target))
      OR jsonb_array_length(recipients)<>4 OR jsonb_array_length(prod_private.prod_block_walk_recipients(target))<>4
      OR public.prod_set_item_inquiry_coverage_v1(true,target,rev,token)->>'replayed'<>'true' THEN
      RAISE EXCEPTION 'Missing recipient or replay';
    END IF;
    BEGIN
      PERFORM public.prod_set_item_inquiry_coverage_v1(false,NULL,rev,gen_random_uuid()::text);
      RAISE EXCEPTION 'Accepted stale revision';
    EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;
    END;
    current_status:=public.prod_set_item_inquiry_coverage_v1(false,NULL,rev+1,gen_random_uuid()::text);
    IF current_status->>'sharonAway'<>'false' OR current_status->>'backupUser' IS NOT NULL
      OR jsonb_array_length(prod_private.prod_block_walk_recipients('dylan_collyge'))<>3 THEN
      RAISE EXCEPTION 'Backup remained on Here';
    END IF;
    rev:=rev+2;
    verified:=verified+1;
  END LOOP;
  IF verified<>6 THEN RAISE EXCEPTION 'Roster changed'; END IF;
END
$test$;
ROLLBACK;
