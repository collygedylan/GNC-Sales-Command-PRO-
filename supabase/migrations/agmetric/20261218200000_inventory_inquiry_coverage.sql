BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;

ALTER TABLE public.ph_item_inquiry_coverage ADD COLUMN IF NOT EXISTS backup_user text;

-- Password rotation gates sign-in, not delivery to a confirmed, active mailbox.
CREATE OR REPLACE FUNCTION prod_private.prod_inquiry_inventory()
RETURNS TABLE(username text, name text, role text, department text, is_active boolean, address text)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT u.username::text,coalesce(nullif(u.display_name,''),u.username)::text,u.role::text,
    u.department_name::text,true,lower(a.email)
  FROM public.prod_gnc_00_core_users u
  JOIN auth.users a ON a.id=u.auth_user_id
  LEFT JOIN prod_private.prod_agmetric_directory_source d ON d.username=u.username
  WHERE u.department_name='Inventory' AND u.disabled_at IS NULL AND u.roster_deactivated_at IS NULL
    AND u.role NOT IN ('rep','sales','sales_rep','sales-rep','external')
    AND NOT u.sandbox_suppress_outbound AND (u.native_locked_until IS NULL OR u.native_locked_until<=now())
    AND a.email_confirmed_at IS NOT NULL AND a.deleted_at IS NULL AND (a.banned_until IS NULL OR a.banned_until<=now())
    AND lower(coalesce(nullif(d.document->>'email',''),a.email))=lower(a.email)
    AND a.email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
$$;

CREATE OR REPLACE FUNCTION prod_private.prod_inquiry_manager(p_actor uuid, writing boolean)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  actor text;
BEGIN
  SELECT u.username INTO actor FROM public.prod_gnc_00_core_users u
  WHERE u.auth_user_id=p_actor AND u.role IN ('super-admin','admin','manager')
    AND u.disabled_at IS NULL AND NOT u.must_change_password
    AND (u.native_locked_until IS NULL OR u.native_locked_until<=now())
    AND prod_private.prod_access_for_actor(p_actor,'managers','*')<>'HIDDEN'
    AND (NOT writing OR EXISTS (SELECT FROM public.prod_user_access x
      WHERE x.username=u.username AND x.active AND x.manage_tables='Y'));
  IF actor IS NULL THEN
    RAISE EXCEPTION USING errcode='42501',message='ITEM_INQUIRY_COVERAGE_FORBIDDEN';
  END IF;
  RETURN actor;
END
$$;

CREATE OR REPLACE FUNCTION prod_private.prod_inquiry_choices()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg((to_jsonb(i)-'address')||jsonb_build_object('display_name',i.name)
    ORDER BY i.name,i.username),'[]'::jsonb)
  FROM prod_private.prod_inquiry_inventory() i
$$;

CREATE OR REPLACE FUNCTION public.prod_get_item_inquiry_coverage_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  s public.ph_item_inquiry_coverage;
  choices jsonb;
BEGIN
  PERFORM prod_private.prod_inquiry_manager(auth.uid(),false);
  SELECT * INTO STRICT s FROM public.ph_item_inquiry_coverage WHERE singleton;
  choices:=prod_private.prod_inquiry_choices();
  RETURN jsonb_build_object('ok',true,'sharonAway',s.sharon_away,'revision',s.revision,
    'updatedAt',s.updated_at,'updatedBy',s.updated_by,'backupUser',s.backup_user,
    'backupReady',jsonb_array_length(choices)>0,'users',choices);
END
$$;

CREATE OR REPLACE FUNCTION public.prod_set_item_inquiry_coverage_v1(
  p_away boolean,p_backup_user text,p_expected_revision bigint,p_idempotency_key text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor text:=prod_private.prod_inquiry_manager(auth.uid(),true);
  prior private.item_inquiry_coverage_audit;
  s public.ph_item_inquiry_coverage;
  receipt jsonb;
BEGIN
  IF p_away IS NULL OR p_expected_revision IS NULL OR p_expected_revision<1
    OR length(coalesce(p_idempotency_key,'')) NOT BETWEEN 12 AND 180
    OR p_away IS DISTINCT FROM (p_backup_user IS NOT NULL) THEN
    RAISE EXCEPTION USING errcode='22023',message='ITEM_INQUIRY_COVERAGE_INVALID';
  END IF;
  SELECT * INTO STRICT s FROM public.ph_item_inquiry_coverage WHERE singleton FOR UPDATE;
  SELECT * INTO prior FROM private.item_inquiry_coverage_audit
    WHERE actor_id=auth.uid() AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF prior.requested_away<>p_away OR prior.expected_revision<>p_expected_revision
      OR prior.result->>'backupUser' IS DISTINCT FROM p_backup_user THEN
      RAISE EXCEPTION USING errcode='22023',message='ITEM_INQUIRY_COVERAGE_TOKEN_CONFLICT';
    END IF;
    RETURN prior.result||jsonb_build_object('replayed',true,'users',prod_private.prod_inquiry_choices());
  END IF;
  IF s.revision<>p_expected_revision OR s.sharon_away=p_away THEN
    RAISE EXCEPTION USING errcode='PT409',message='ITEM_INQUIRY_COVERAGE_STALE';
  END IF;
  IF p_away AND NOT EXISTS(SELECT FROM prod_private.prod_inquiry_inventory() WHERE username=p_backup_user) THEN
    RAISE EXCEPTION USING errcode='22023',message='ITEM_INQUIRY_COVERAGE_UNAVAILABLE';
  END IF;
  UPDATE public.ph_item_inquiry_coverage SET sharon_away=p_away,backup_user=p_backup_user,
    revision=revision+1,updated_by=actor,updated_at=clock_timestamp() WHERE singleton;
  receipt:=public.prod_get_item_inquiry_coverage_v1();
  INSERT INTO private.item_inquiry_coverage_audit(actor_id,idempotency_key,requested_away,
    expected_revision,previous_away,result)
  VALUES(auth.uid(),p_idempotency_key,p_away,p_expected_revision,s.sharon_away,receipt-'users');
  RETURN receipt;
END
$$;

-- Only this table is bound to the production Edge profile.
CREATE OR REPLACE FUNCTION public.prod_manager_table_management_v2397(
  p_actor_id uuid,p_operation text,p_table text,p_payload jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  choices jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' OR p_table IS DISTINCT FROM 'inquiry-coverage'
    OR p_operation IS NULL OR p_operation NOT IN ('users','read','create','update','delete') THEN
    RAISE EXCEPTION USING errcode='42501',message='MANAGER_TABLE_OPERATION_FORBIDDEN';
  END IF;
  PERFORM prod_private.prod_inquiry_manager(p_actor_id,p_operation NOT IN ('users','read'));
  IF p_operation='users' THEN
    choices:=prod_private.prod_inquiry_choices();
    RETURN jsonb_build_object('ok',true,'rows',choices,'total',jsonb_array_length(choices));
  END IF;
  IF p_operation IN ('create','update') AND EXISTS(
    SELECT FROM unnest(array[p_payload->>'primary_user',p_payload->>'backup_user']) x
    WHERE nullif(x,'') IS NOT NULL AND NOT EXISTS(
      SELECT FROM prod_private.prod_inquiry_inventory() i WHERE i.username=x)) THEN
    RAISE EXCEPTION USING errcode='22023',message='MANAGER_TABLE_USER_NOT_ACTIVE';
  END IF;
  RETURN public.manager_table_management_v2397(p_actor_id,p_operation,p_table,p_payload);
END
$$;

REVOKE ALL ON FUNCTION prod_private.prod_inquiry_inventory(),prod_private.prod_inquiry_choices(),
  prod_private.prod_inquiry_manager(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.prod_manager_table_management_v2397(uuid,text,text,jsonb)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prod_manager_table_management_v2397(uuid,text,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.prod_get_item_inquiry_coverage_v1(),
  public.prod_set_item_inquiry_coverage_v1(boolean,text,bigint,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.prod_get_item_inquiry_coverage_v1(),
  public.prod_set_item_inquiry_coverage_v1(boolean,text,bigint,text) TO authenticated;

-- Preserve the existing event and provider envelopes. Count distinct intended users, including actor overlap.
CREATE OR REPLACE FUNCTION prod_private.prod_block_walk_recipients(p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  s public.ph_item_inquiry_coverage;
  wanted text[]:=array['dylan_collyge','megan_kelly','sharon_combs',p_actor];
  people jsonb;
BEGIN
  SELECT * INTO STRICT s FROM public.ph_item_inquiry_coverage WHERE singleton;
  IF s.sharon_away THEN
    IF NOT EXISTS (SELECT FROM prod_private.prod_inquiry_inventory() WHERE username=s.backup_user) THEN
      RAISE EXCEPTION 'Block Walk inquiry recipient coverage is unavailable';
    END IF;
    wanted:=array_append(wanted,s.backup_user);
  END IF;
  SELECT jsonb_agg(jsonb_build_object('username',u.username,'email',lower(a.email)) ORDER BY u.username)
  INTO people FROM public.prod_gnc_00_core_users u JOIN auth.users a ON a.id=u.auth_user_id
  LEFT JOIN prod_private.prod_agmetric_directory_source d ON d.username=u.username
  WHERE u.username=ANY(wanted) AND u.disabled_at IS NULL AND NOT u.sandbox_suppress_outbound
    AND (u.native_locked_until IS NULL OR u.native_locked_until<=now()) AND a.email_confirmed_at IS NOT NULL
    AND a.deleted_at IS NULL AND (a.banned_until IS NULL OR a.banned_until<=now())
    AND lower(coalesce(nullif(d.document->>'email',''),a.email))=lower(a.email);
  IF p_actor IS NULL OR jsonb_array_length(people) IS DISTINCT FROM (SELECT count(DISTINCT v) FROM unnest(wanted) v) THEN
    RAISE EXCEPTION 'Block Walk inquiry recipient coverage is unavailable';
  END IF;
  RETURN people;
END
$$;

DO $migration$
DECLARE
  enqueue regprocedure:='prod_private.prod_block_walk_enqueue(public.prod_block_walk_headers,text)'::regprocedure;
  freeze_fn regprocedure:='private.freeze_item_inquiry_coverage_v1()'::regprocedure;
  body text;
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=enqueue)<>'0189518620069efdaf88d6b50b78b290'
    OR (SELECT md5(prosrc) FROM pg_proc WHERE oid=freeze_fn)<>'ec07f6a5757b0234d129b0c2eae64fcc' THEN
    RAISE EXCEPTION 'Unexpected coverage delivery definition';
  END IF;
  body:=replace(pg_get_functiondef(enqueue),
    'jsonb_array_length(coalesce(people,''[]''))<>(case when (select sharon_away from public.ph_item_inquiry_coverage where singleton) then 4 else 3 end)',
    'people is null');
  IF body=pg_get_functiondef(enqueue) THEN RAISE EXCEPTION 'Missing coverage cardinality guard'; END IF;
  EXECUTE body;
  body:=replace(pg_get_functiondef(freeze_fn),
    'sunday_email := private.item_inquiry_verified_email_v1(''sunday_ellis'');',
    'select address into sunday_email from prod_private.prod_inquiry_inventory() where username=s.backup_user;');
  IF body=pg_get_functiondef(freeze_fn) THEN RAISE EXCEPTION 'Missing frozen coverage owner'; END IF;
  body:=replace(body,'''sundayAdded'',applied',
    '''sundayAdded'',false,''backupAdded'',applied,''backupUser'',s.backup_user');
  EXECUTE replace(body,'sunday_email','backup_email');
END
$migration$;
NOTIFY pgrst,'reload schema';
COMMIT;
