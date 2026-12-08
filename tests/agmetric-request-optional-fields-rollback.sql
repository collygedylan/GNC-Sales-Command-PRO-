DO $proof$
DECLARE
  actor public.prod_gnc_00_core_users;
  item public.prod_gnc_inventory_master;
  mapped record;
  prepared jsonb;
  input_row jsonb;
  receipt jsonb;
  result jsonb;
  command_id uuid;
  ordinal integer;
  outcomes text[] := '{}';
BEGIN
  SELECT * INTO STRICT actor FROM public.prod_gnc_00_core_users
    WHERE username='dylan_collyge' AND disabled_at IS NULL;
  PERFORM set_config('request.jwt.claim.sub',actor.auth_user_id::text,true);
  SELECT i.* INTO STRICT item FROM public.prod_gnc_inventory_master i
    WHERE i.is_drive_row AND i.present_in_drive AND i.is_active AND i.warehouse_id='10-PH'
      AND nullif(i.itemcode,'') IS NOT NULL AND nullif(i.locationcode,'') IS NOT NULL
    ORDER BY (i.locationcode='C.16.000' AND i.commonname ILIKE '%adagio%') DESC NULLS LAST,
      i.unique_id LIMIT 1;
  SELECT d.*, u.username INTO STRICT mapped
    FROM prod_private.prod_request_directory_rows_scoped(null,null,null) d
    JOIN public.prod_gnc_00_core_users u ON u.disabled_at IS NULL AND u.username <> 'kayla_knepp'
      AND replace(u.username,'_','') IN (
        regexp_replace(lower(d.salesrepname),'[^a-z0-9]','','g'),
        regexp_replace(lower(split_part(d.salesrepname,',',2)||split_part(d.salesrepname,',',1)),'[^a-z0-9]','','g'))
    WHERE d.customername <> 'N/A' AND d.consigneename <> 'N/A'
    ORDER BY d.salesrepid,d.customeridentityid,d.consigneeid LIMIT 1;
  prepared := jsonb_build_object(
    'master_id',item.unique_id,'itemcode',item.itemcode,'locationcode',item.locationcode,'lotcode',item.lotcode,
    'request_folder','29G rollback fixture','request_source','general','available_qty',98,'on_hand',100,
    'desired_spec','N/A','est_ship','ASAP','req_reserve','NO',
    'customeridentityid','N/A','customername','N/A','consigneeidentityid','N/A','consigneename','N/A','req_customer','N/A',
    'request_selected_salesrep_id',null,'request_selected_rep_username','jd_jones');

  SET LOCAL ROLE authenticated;
  FOR ordinal IN 1..3 LOOP
    command_id := gen_random_uuid();
    input_row := prepared || jsonb_build_object('unique_id','REQ-29G-'||command_id::text);
    IF ordinal=1 THEN input_row := input_row || '{"req_qty":null}'::jsonb; END IF;
    IF ordinal=2 THEN input_row := input_row || '{"req_qty":""}'::jsonb; END IF;
    IF ordinal=3 THEN
      input_row := input_row || jsonb_build_object('req_qty',25,'request_selected_salesrep_id',mapped.salesrepid,
        'request_selected_rep_username',mapped.username,'customeridentityid',mapped.customeridentityid,
        'customername',mapped.customername,'consigneeidentityid',mapped.consigneeid,'consigneename',mapped.consigneename,
        'req_customer',mapped.customername);
    END IF;
    receipt := public.prod_create_request_batch(command_id,jsonb_build_array(input_row));
    result := receipt->'rows'->0;
    IF receipt->>'client_batch_id' IS DISTINCT FROM command_id::text
      OR receipt->>'delivery_state' IS DISTINCT FROM 'pending'
      OR result->>'unique_id' IS DISTINCT FROM input_row->>'unique_id'
      OR result->>'request_selected_rep_username' IS DISTINCT FROM input_row->>'request_selected_rep_username'
      OR result->>'customeridentityid' IS DISTINCT FROM input_row->>'customeridentityid'
      OR result->>'consigneeidentityid' IS DISTINCT FROM input_row->>'consigneeidentityid'
      OR result->>'customername' IS DISTINCT FROM input_row->>'customername'
      OR result->>'consigneename' IS DISTINCT FROM input_row->>'consigneename'
      OR result->>'req_customer' IS DISTINCT FROM input_row->>'req_customer'
      OR result->>'req_qty' IS DISTINCT FROM (CASE WHEN ordinal<3 THEN '0' ELSE '25' END)
      OR result->>'request_qty' IS DISTINCT FROM result->>'req_qty'
      OR result->>'effective_qty' IS DISTINCT FROM (CASE WHEN ordinal<3 THEN '98' ELSE '25' END)
      OR result->>'desired_spec' IS DISTINCT FROM 'N/A' OR result->>'est_ship' IS DISTINCT FROM 'ASAP'
      OR result->>'req_reserve' IS DISTINCT FROM 'NO'
      OR public.prod_create_request_batch(command_id,jsonb_build_array(input_row)) IS DISTINCT FROM receipt THEN
      RAISE EXCEPTION 'Fixture % returned a mismatched receipt',ordinal;
    END IF;
    outcomes := array_append(outcomes, 'confirmed and replayed case '||ordinal::text);
  END LOOP;
  BEGIN
    PERFORM public.prod_create_request_batch(command_id,jsonb_build_array(input_row||'{"req_qty":26}'::jsonb));
    RAISE EXCEPTION 'Mismatched idempotency replay accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'Request batch identity changed' THEN RAISE; END IF;
  END;
  FOR ordinal IN 1..2 LOOP
    command_id := gen_random_uuid();
    input_row := prepared || jsonb_build_object('unique_id','REQ-29G-'||command_id::text);
    IF ordinal=1 THEN input_row := input_row || '{"customeridentityid":"wrong-real-id"}'::jsonb; END IF;
    IF ordinal=2 THEN input_row := input_row || '{"request_selected_rep_username":"kayla_knepp"}'::jsonb; END IF;
    BEGIN
      PERFORM public.prod_create_request_batch(command_id,jsonb_build_array(input_row));
      RAISE EXCEPTION 'Unauthorized fixture accepted';
    EXCEPTION WHEN SQLSTATE '22023' OR SQLSTATE '42501' THEN
      IF (ordinal=1 AND SQLERRM<>'REQUEST_CUSTOMER_MAPPING_REQUIRED')
        OR (ordinal=2 AND SQLERRM<>'Request sales rep denied') THEN RAISE; END IF;
    END;
  END LOOP;
  RESET ROLE;
  IF (SELECT count(*) FROM public.prod_gnc_field_jobs_y_grading WHERE unique_id LIKE 'REQ-29G-%'
      AND req_status='Pending') <> 3
    OR (SELECT count(*) FROM public.prod_gnc_field_jobs_y_grading WHERE unique_id LIKE 'REQ-29G-%'
      AND req_qty='0' AND request_qty=0 AND is_default_qty) <> 2
    OR (SELECT count(*) FROM public.prod_gnc_00_core_email_outbox WHERE request_id LIKE 'REQ-29G-%'
      AND status='pending') <> 3 THEN
    RAISE EXCEPTION 'Expected three pending queue and delivery records';
  END IF;
  RAISE NOTICE '%, wrong tuple, denied rep, and changed replay rejected',outcomes;
END
$proof$;
