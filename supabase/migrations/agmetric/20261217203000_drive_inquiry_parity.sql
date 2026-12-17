-- The V7 projector checks editable fields and duplicate actions. Narrow that broader
-- workflow to the exact proposals supported by the native inquiry and its outbox.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '10s';

CREATE OR REPLACE FUNCTION prod_private.prod_drive_inquiry_hold(projected jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  actions jsonb := projected#>'{transaction,requestActions}';
  holds jsonb := projected#>'{transaction,holdStopProposals}';
  proposal jsonb := holds->0;
  supported constant text[] := ARRAY['inventory_fields','priority_change','hold','stop_ship','take_off_hold','off_stop_ship'];
  remaining jsonb := actions - 'inventory_fields' - 'priority_change';
  row_input jsonb;
  change jsonb;
  has_priority boolean := false;
BEGIN
  IF EXISTS (SELECT FROM jsonb_array_elements_text(actions) a WHERE NOT a=ANY(supported))
    OR jsonb_array_length(holds)>1
    OR remaining IS DISTINCT FROM (CASE WHEN holds='[]' THEN '[]'::jsonb
      ELSE jsonb_build_array(proposal->>'action') END)
    OR (proposal IS NOT NULL AND NOT EXISTS (
      SELECT FROM jsonb_array_elements(projected->'rowOverlays') r WHERE r->>'unique_id'=proposal->>'sourceUid'
    )) THEN
    RAISE EXCEPTION 'DRIVE_RECLASS_INQUIRY_ACTION_UNAVAILABLE' USING ERRCODE='22023';
  END IF;
  FOR row_input IN SELECT value FROM jsonb_array_elements(projected->'rowOverlays') LOOP
    IF jsonb_typeof(row_input->'proposals') IS DISTINCT FROM 'array' OR jsonb_array_length(row_input->'proposals')>1 THEN
      RAISE EXCEPTION 'DRIVE_RECLASS_V7_ACTIONS_INVALID' USING ERRCODE='22023';
    END IF;
    change := row_input#>'{proposals,0}';
    CONTINUE WHEN change IS NULL;
    IF change->>'action' IS DISTINCT FROM 'priority_change'
      OR jsonb_typeof(change->'priority') IS DISTINCT FROM 'string'
      OR change->>'priority' !~ '^([1-9][0-9]?)?$'
      OR jsonb_typeof(row_input#>'{expected,priority}') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'DRIVE_RECLASS_V6_PRIORITY_INVALID' USING ERRCODE='22023';
    END IF;
    has_priority := true;
  END LOOP;
  IF has_priority IS DISTINCT FROM (actions ? 'priority_change') THEN
    RAISE EXCEPTION 'DRIVE_RECLASS_V7_ACTIONS_INVALID' USING ERRCODE='22023';
  END IF;
  RETURN proposal;
END
$$;

CREATE FUNCTION prod_private.prod_drive_inquiry_apply_row(
  stock public.prod_gnc_inventory_master, actor public.prod_gnc_00_core_users,
  row_input jsonb, proposal jsonb, command text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  desired text := row_input#>>'{proposals,0,priority}';
  patch jsonb;
  fields jsonb;
  status_patch jsonb := '{}';
  pul jsonb;
BEGIN
  IF desired IS NOT NULL THEN
    IF coalesce(stock.priority,'') IS DISTINCT FROM row_input#>>'{expected,priority}' THEN
      RAISE EXCEPTION 'DRIVE_RECLASS_SOURCE_CHANGED' USING ERRCODE='PT409';
    END IF;
    status_patch := jsonb_build_object('priority',desired);
  END IF;
  IF stock.unique_id=proposal->>'sourceUid' THEN
    PERFORM prod_private.prod_require_reclass_lot(stock);
    status_patch := status_patch || prod_private.prod_drive_status_patch(stock,proposal);
  END IF;
  pul := prod_private.prod_save_reclass_pul(stock,actor,row_input->'fieldEdits');
  patch := prod_private.prod_drive_inquiry_field_patch(stock,actor,
    jsonb_path_query_array(row_input->'fieldEdits','$[*] ? (@.field != "specialpuller")'));
  IF patch <> '{}' OR pul IS NOT NULL THEN
    fields := prod_private.prod_drive_inquiry_save_fields(stock,actor,patch,command);
  END IF;
  IF status_patch <> '{}' THEN
    PERFORM prod_private.prod_eval_write_inventory_fields(stock,status_patch
      || jsonb_build_object('last_updated',clock_timestamp()));
  END IF;
  IF desired IS NOT NULL THEN
    fields := coalesce(fields,jsonb_build_object('unique_id',stock.unique_id)) || jsonb_build_object(
      'before',coalesce(fields->'before','{}') || jsonb_build_object('priority',stock.priority),
      'after',coalesce(fields->'after','{}') || jsonb_build_object('priority',desired),
      'changedFields',coalesce(fields->'changedFields','[]') || '["priority"]'::jsonb);
  END IF;
  RETURN jsonb_build_object('fields',fields,'pul',pul);
END
$$;

REVOKE ALL ON FUNCTION prod_private.prod_drive_inquiry_apply_row(
  public.prod_gnc_inventory_master,public.prod_gnc_00_core_users,jsonb,jsonb,text
) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION prod_private.prod_drive_inquiry_report_row(stock public.prod_gnc_inventory_master, pul jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object(
      'warehouse_id',stock.warehouse_id,'unique_id',stock.unique_id,'itemcode',stock.itemcode,
      'commonname',stock.commonname,'contsize',stock.contsize,'source',stock.source,
      'lotcode',stock.lotcode,'locationcode',stock.locationcode,'priority',stock.priority,
      'ptronhand',stock.ptronhand,'ptrreviewed',stock.ptrreviewed,'season',stock.season,
      'holdstopcode',stock.holdstopcode,'holdstopreason',stock.holdstopreason,'holdstopbegindate',stock.holdstopbegindate,
      'locationnote',stock.locationnote,'locationptn1',stock.locationptn1,'locationnotedate',stock.locationnotedate,
      'pul_value',coalesce(stock.specialpuller,'')) || coalesce(nullif(pul,'null'),'{}')
$$;

REVOKE ALL ON FUNCTION prod_private.prod_drive_inquiry_report_row(public.prod_gnc_inventory_master,jsonb)
  FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION prod_private.prod_drive_inquiry_plan(
  p_actor public.prod_gnc_00_core_users, p_payload jsonb, p_key text
) RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  projected jsonb := prod_private.prod_project_reclass_editable_fields_v7(p_payload);
  proposal jsonb := prod_private.prod_drive_inquiry_hold(projected);
  anchor public.prod_gnc_inventory_master;
  stock public.prod_gnc_inventory_master;
  row_input jsonb;
  applied jsonb;
  field_receipts jsonb := '[]';
  report_rows jsonb := '[]';
  edits jsonb := '[]';
  explanation text;
  mail_status jsonb;
  pul_edits jsonb := '[]';
BEGIN
  anchor := prod_private.prod_drive_inquiry_row(p_actor,projected#>>'{source,unique_id}',projected->'source',NULL);
  FOR row_input IN SELECT value FROM jsonb_array_elements(projected->'rowOverlays')
    WHERE value->'fieldEdits'<>'[]' OR value->'proposals'<>'[]' OR value->>'unique_id'=proposal->>'sourceUid'
    ORDER BY value->>'unique_id'
  LOOP
    stock := prod_private.prod_drive_inquiry_row(p_actor,row_input->>'unique_id',row_input->'expected',anchor.warehouse_id);
    IF stock.itemcode IS DISTINCT FROM anchor.itemcode THEN
      RAISE EXCEPTION 'DRIVE_RECLASS_SOURCE_CHANGED' USING ERRCODE='PT409';
    END IF;
    explanation := btrim(coalesce(p_payload#>>ARRAY['reclassExplanations',stock.unique_id],''));
    IF length(explanation)>4000 OR (explanation='' AND p_actor.role NOT IN ('admin','super-admin')) THEN
      RAISE EXCEPTION 'INVENTORY_RECLASS_EXPLANATION_REQUIRED' USING ERRCODE='22023';
    END IF;
    IF stock.unique_id=proposal->>'sourceUid' THEN
      mail_status := jsonb_build_object('unique_id',stock.unique_id,'before',prod_private.prod_reclass_mail_status(stock));
    END IF;
    applied := prod_private.prod_drive_inquiry_apply_row(stock,p_actor,row_input,proposal,p_key);
    IF applied->'pul'<>'null' THEN
      pul_edits := pul_edits || jsonb_build_array(applied->'pul');
    END IF;
    IF applied->'fields'<>'null' THEN
      field_receipts := field_receipts || jsonb_build_array(applied->'fields');
    END IF;
    SELECT i.* INTO STRICT stock FROM public.prod_gnc_inventory_master i
      WHERE i.unique_id=row_input->>'unique_id' AND i.warehouse_id=anchor.warehouse_id AND i.source_record_kind='DRIVE';
    IF stock.unique_id=proposal->>'sourceUid' THEN
      mail_status := mail_status || jsonb_build_object('after',prod_private.prod_reclass_mail_status(stock));
    END IF;
    edits := edits || jsonb_build_array(prod_private.prod_drive_status_receipt(stock));
    report_rows := report_rows || jsonb_build_array(prod_private.prod_drive_inquiry_report_row(stock,applied->'pul'));
  END LOOP;
  IF edits='[]' THEN
    RAISE EXCEPTION 'DRIVE_RECLASS_V7_FIELDS_INVALID' USING ERRCODE='22023';
  END IF;
  RETURN jsonb_build_object('rows',report_rows,'inventoryFields',field_receipts,'pulEdits',pul_edits,'mailHoldStop',mail_status,
    'activeSeasonContext',prod_private.prod_reclass_mail_season(),'movements','[]'::jsonb,
    'liveEdits',edits,'workflowPolicyVersion',projected->>'workflowPolicyVersion','sourceWarehouse',anchor.warehouse_id,
    'keyingWarehouse',CASE WHEN anchor.warehouse_id='60-HL' THEN '10-PH' ELSE NULL END);
END
$$;
