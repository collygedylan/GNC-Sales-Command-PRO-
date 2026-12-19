begin;
set local lock_timeout='1s';
set local statement_timeout='8s';
do $scope$
declare
  body text;
  item record;
  name text;
  names text[]:=array['prod_request_photo_intent_allowed','prod_register_request_photo_ids',
    'prod_assert_request_photo_object','prod_save_native_request','prod_prepare_request_photo_upload_v3100',
    'prod_append_request_photo_intent_v3079'];
begin
  body:=pg_get_viewdef('public.prod_ph_requests_pending'::regclass,true);
  if md5(body)<>'74192a6539248a3d469b10ce3a565382' then raise exception 'Pending projection changed'; end if;
  execute 'create view public.prod_ph_requests_pending_hl220 with (security_invoker=true) as '||
    replace(body,'''10-PH''','''60-HL''');
  for item in select * from (values
    ('prod_private.prod_request_photo_intent_allowed(public.prod_gnc_field_jobs_y_grading,text)','607ac07d617bad899a83586f60b17dd5'),
    ('prod_private.prod_register_request_photo_ids(public.prod_gnc_field_jobs_y_grading,jsonb)','00dc1450f073b61e69b3a29310d3128d'),
    ('prod_private.prod_assert_request_photo_object(public.prod_gnc_field_jobs_y_grading,text,text)','9f89cfe5d0c31ebb34082d083ae67079'),
    ('prod_private.prod_save_native_request(public.prod_gnc_field_jobs_y_grading,jsonb,boolean)','f434e2836b61d39e1ed7cff5f3a000d1'),
    ('public.prod_prepare_request_photo_upload_v3100(jsonb,text,text)','b356bd6fb317d8e06b815d0783fedc3d'),
    ('public.prod_append_request_photo_intent_v3079(text,text,text,text)','6cca8a258c6efdc3fc4bbb88b68c6eb1')
  ) as pinned(signature,digest) loop
    body:=pg_get_functiondef(item.signature::regprocedure);
    if md5(body)<>item.digest then raise exception 'Changed Request owner %',item.signature; end if;
    foreach name in array names loop
      body:=replace(body,name||'(',name||'_hl220(');
    end loop;
    body:=replace(replace(body,'CREATE OR REPLACE FUNCTION','CREATE FUNCTION'),'''10-PH''','''60-HL''');
    if position('_hl220(' in split_part(body,E'\n',1))=0 then raise exception 'Missing HL binding'; end if;
    execute body;
    execute 'revoke all on function '||replace(item.signature,'(','_hl220(')||' from public,anon,authenticated';
    if item.signature like 'public.%' then
      execute 'grant execute on function '||replace(item.signature,'(','_hl220(')||' to authenticated';
    end if;
  end loop;
end $scope$;
revoke all on public.prod_ph_requests_pending_hl220 from public,anon,authenticated;
grant select on public.prod_ph_requests_pending_hl220 to authenticated;

create function public.prod_save_hl_request_v220(p_request_id text,p_patch jsonb,p_complete boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare req public.prod_gnc_field_jobs_y_grading;
begin
  if auth.uid() is null or prod_private.prod_actor_username() is null
    or not exists(select from auth.sessions where user_id=auth.uid() and id=(auth.jwt()->>'session_id')::uuid)
    or prod_private.prod_can_read('60-HL','requests','request_pending') is not true
    or public.prod_gnc_effective_access('requests','request_pending') is distinct from 'FULL_EDIT'
    or p_complete is null then raise insufficient_privilege; end if;
  select * into strict req from public.prod_gnc_field_jobs_y_grading where warehouse_id='60-HL'
    and record_kind in ('REQUEST_PENDING','REQUEST_COMPLETED') and unique_id=p_request_id for update;
  if (req.record_kind='REQUEST_PENDING' and prod_private.prod_request_photo_row_allowed(req) is not true)
    or (req.record_kind='REQUEST_COMPLETED' and req.completed_by_username is distinct from prod_private.prod_actor_username())
    or (p_complete and prod_private.prod_directory_explicit_allowed(prod_private.prod_active_actor(),'mark_done') is false)
    then raise insufficient_privilege; end if;
  return prod_private.prod_save_native_request_hl220(req,p_patch,p_complete);
end $$;
revoke all on function public.prod_save_hl_request_v220(text,jsonb,boolean) from public,anon;
grant execute on function public.prod_save_hl_request_v220(text,jsonb,boolean) to authenticated;
commit;
