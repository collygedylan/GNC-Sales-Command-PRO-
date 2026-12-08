DO $patch$
DECLARE
  rep_function regprocedure := 'prod_private.prod_request_selected_rep(jsonb,public.prod_gnc_00_core_users)'::regprocedure;
  insert_function regprocedure := 'prod_private.prod_insert_request_command(uuid,jsonb,public.prod_gnc_00_core_users)'::regprocedure;
  rep_source text;
  insert_source text;
  rep_digest text;
  insert_digest text;
BEGIN
  SELECT md5(prosrc), pg_get_functiondef(oid) INTO STRICT rep_digest, rep_source
  FROM pg_proc WHERE oid = rep_function;
  SELECT md5(prosrc), pg_get_functiondef(oid) INTO STRICT insert_digest, insert_source
  FROM pg_proc WHERE oid = insert_function;

  IF rep_digest <> '7db4ba8b50f910c88690735e35ded787'
    OR insert_digest <> '929863ef1c70fbc81ff429dbe90711cb' THEN
    RAISE EXCEPTION 'Installed Request functions do not match the reviewed definitions';
  END IF;

  rep_source := replace(rep_source, $before$
 if pair is null then raise exception 'REQUEST_CUSTOMER_MAPPING_REQUIRED' using errcode='22023'; end if;
 select u.* into rep from public.prod_gnc_00_core_users u where u.disabled_at is null
$before$, $after$
 if pair is null and p_row->>'customername'='N/A' and p_row->>'consigneename'='N/A'
  and (p_row->>'customeridentityid',p_row->>'consigneeidentityid') in
   (('N/A','N/A'),('AGDATA_NA_CUSTOMER','AGDATA_NA_CONSIGNEE')) then
  select u.* into rep from public.prod_gnc_00_core_users u
  where u.username=p_row->>'request_selected_rep_username' and u.disabled_at is null
   and coalesce(prod_private.prod_directory_explicit_allowed(u,'create_request'),
    prod_private.prod_access_for_actor(u.auth_user_id,'requests')='FULL_EDIT');
 elsif pair is null then
  raise exception 'REQUEST_CUSTOMER_MAPPING_REQUIRED' using errcode='22023';
 else
 select u.* into rep from public.prod_gnc_00_core_users u where u.disabled_at is null
$after$);
  rep_source := replace(rep_source, ' if rep.id is null or rep.username=', E' end if;\n if rep.id is null or rep.username=');

  insert_source := replace(insert_source, E'begin\n p_row:=prod_private.prod_normalize_request_input(p_row);',
   E' quantity_omitted boolean := nullif(btrim(p_row->>''req_qty''),'''') is null\n'
   || E'  or prod_private.prod_stock_quantity(p_row->>''req_qty'')=0;\n'
   || E'begin\n p_row:=prod_private.prod_normalize_request_input(p_row);');
  insert_source := replace(insert_source, ' payload:=payload||prod_private.prod_request_read_defaults(payload);',
   E' payload:=payload||prod_private.prod_request_read_defaults(payload);\n'
   || E' if quantity_omitted then\n'
   || E'  payload:=payload||jsonb_build_object(''req_qty'',0,''request_qty'',0,''is_default_qty'',true);\n'
   || ' end if;');

  IF position('elsif pair is null then' in rep_source) = 0
   OR position('quantity_omitted boolean' in insert_source) = 0
   OR position('if quantity_omitted then' in insert_source) = 0 THEN
    RAISE EXCEPTION 'Request hotfix patch anchors are missing';
  END IF;
  EXECUTE rep_source;
  EXECUTE insert_source;
END
$patch$;
