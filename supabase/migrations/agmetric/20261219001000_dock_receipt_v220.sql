begin;
set local lock_timeout='1500ms';
set local statement_timeout='6s';
set local search_path=pg_catalog,public;

-- Pin all four definitions. Existing callers and the previous release retain their own entrypoints.
do $install$
declare
  f record;
  definition text;
  original text;
  source_name text;
  target_name text;
begin
  for f in select * from (values
    ('prod_private.prod_dock_pipeline_project(public.prod_gnc_00_core_users,text,text,jsonb)',
     '4fc98b4d539e04e2e561959af2c9f3a3',
     $a$when v.stage='inspector' then t.inspector=a.name$a$,
     $b$when v.stage='inspector' then a.power or t.inspector=a.name$b$),
    ('prod_private.prod_dock_pipeline_permissions(public.prod_gnc_00_core_users,text)',
     '7aa28edab3b821871ffb69c8f1b55a74',
     $a$bool_or(t.inspector=p_actor.username) or elevated$a$,
     $b$bool_or(t.inspector=p_actor.username) or power or elevated$b$),
    ('prod_private.prod_dock_pipeline_command(public.prod_gnc_00_core_users,text,text,jsonb)',
     '8e6b0e5c6af420088dbb38aace21cc25',
     $a$and (lower(coalesce(o.suspend_candidate_state,'')) in ('approved','fulfilled')$a$,
     $b$and (o.suspend_completed is true or lower(coalesce(o.suspend_candidate_state,'')) in ('approved','fulfilled')$b$),
    ('public.prod_gnc_save_dock_item_progress(text,text,text)',
     '4b30e9003e34c4a7664d1ca575f4adb6',
     $a$prod_private.prod_dock_pipeline_permissions($a$,
     $b$prod_private.prod_dock_pipeline_permissions_v220($b$)
  ) as bindings(signature,digest,anchor,replacement)
  loop
    select pg_get_functiondef(oid),prosrc into strict definition,original from pg_proc where oid=f.signature::regprocedure;
    if md5(original)<>f.digest or array_length(string_to_array(original,f.anchor),1)<>2 then
      raise exception 'Unexpected Dock source %',f.signature;
    end if;
    source_name:=split_part(f.signature,'(',1);
    target_name:=source_name||'_v220';
    definition:=replace(definition,'CREATE OR REPLACE FUNCTION '||source_name||'(','CREATE FUNCTION '||target_name||'(');
    if not starts_with(definition,'CREATE FUNCTION '||target_name||'(') then raise exception 'Invalid destination'; end if;
    definition:=replace(definition,f.anchor,f.replacement);
    definition:=replace(definition,'prod_private.prod_dock_pipeline_project(','prod_private.prod_dock_pipeline_project_v220(');
    definition:=replace(definition,'prod_private.prod_dock_pipeline_command(','prod_private.prod_dock_pipeline_command_v220(');
    execute definition;
    execute format('revoke all on function %s from public,anon,authenticated,service_role',replace(f.signature,source_name,target_name));
  end loop;
end $install$;
grant execute on function public.prod_gnc_save_dock_item_progress_v220(text,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
