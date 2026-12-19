begin;
set local statement_timeout='5s';
set local lock_timeout='1s';
create function public.prod_project_departments_v220()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare actor public.prod_gnc_00_core_users:=prod_private.prod_project_actor(auth.uid());
begin
  if actor.disabled_at is not null or actor.division_scope not in ('ALL','10-PH')
     or not coalesce('10-PH'=any(actor.allowed_farms),false) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_object_agg(r.username,coalesce(
    nullif(trim(r.sheet7_fields->>'department_name'),''),
    nullif(trim(r.sheet7_fields->>'department'),''),'Unassigned')),'{}'::jsonb)
    from public.prod_user_controls_roster r
    join jsonb_array_elements(prod_private.project_dispatch_roster()) member
      on member->>'username'=r.username and member->'available'='true'::jsonb);
end $$;
revoke all on function public.prod_project_departments_v220() from public,anon;
grant execute on function public.prod_project_departments_v220() to authenticated;
commit;
