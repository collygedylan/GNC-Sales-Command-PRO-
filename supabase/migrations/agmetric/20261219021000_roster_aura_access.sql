-- AgMetric 3.1.222. Preserve the app-access-v1 shape and all dataset-specific grants.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '8s';

do $guard$
begin
    if (select md5(prosrc) from pg_proc where oid='public.prod_get_my_app_permissions_v1()'::regprocedure)
        is distinct from '7506fc73392dd00345acd35853dd34a4'
        or (select md5(prosrc) from pg_proc where oid='public.prod_gnc_bloomscapes_aura_access()'::regprocedure)
        is distinct from '339807cac9e10d0e6c74eeabb42d19a6'
        or (select md5(prosrc) from pg_proc where oid='prod_private.lock_roster_member_v159'::regproc)
            is distinct from '76df4c441014d6cb9ab4b859df735d91'
        or (select md5(prosrc) from pg_proc where oid='prod_private.lock_roster_role_v159'::regproc)
            is distinct from '02053c78dad3f5f48465fa3a50c1395e'
        or (select md5(prosrc) from pg_proc where oid='public.upsert_user_roster_access_v1'::regproc)
            is distinct from '909d84802692f6be4c0709e0ea6a3d81'
        or (select md5(prosrc) from pg_proc where oid='public.create_user_enrollment_link_v1'::regproc)
            is distinct from '19192244e27dab6b2e4ac5c85ad27960'
        or (select md5(prosrc) from pg_proc where oid='public.prod_save_roster_role_v1'::regproc)
            is distinct from '481db8040f1dc457f3a5d406e794a8f3' then
        raise exception 'Review changed permission RPCs before installing';
    end if;
end $guard$;

create or replace function public.prod_get_my_app_permissions_v1()
returns jsonb language plpgsql stable security definer set search_path = ''
as $fn$
declare
    actor public.prod_gnc_00_core_users:=prod_private.prod_active_actor();
    permissions jsonb;
    enabled boolean;
begin
    if actor.id is null then raise exception 'APP_ACCESS_PROFILE_REQUIRED' using errcode='42501'; end if;
    select actor.role in ('super-admin','admin') or coalesce(
        (actor.user_sub_feature_overrides->>'managers.aura')::boolean,
        (r.sub_feature_toggles->>'managers.aura')::boolean,false)
    into enabled
    from (select 1) subject left join public.ph_role_auto_configs r on r.role=actor.role;

    select jsonb_agg(case when item->>'permissionKey' in ('view_aura','use_aura_assistant')
        then item||jsonb_build_object('allowed',enabled,'source','roster') else item end order by n)
    into permissions
    from jsonb_array_elements(prod_private.prod_permission_entries(actor.auth_user_id)) with ordinality p(item,n);
    return jsonb_build_object('contractVersion','app-access-v1','enforcementMode','enforced',
        'policyVersion',1,'policyRevision',1,'dataPermissionVersion',
        md5(actor.auth_user_id::text||actor.allowed_farms::text||permissions::text),
        'username',actor.username,'role',actor.role,'permissions',permissions,
        'allowed_farms',actor.allowed_farms,'default_farm',actor.default_farm,
        'requires_farm_session_confirm',actor.requires_farm_session_confirm,
        'view_as_roster',prod_private.prod_view_as_boot_roster(actor));
end $fn$;

create or replace function public.prod_gnc_bloomscapes_aura_access()
returns jsonb language plpgsql stable set search_path = ''
as $fn$
declare
    grants jsonb := public.prod_get_my_app_permissions_v1();
    flags jsonb;
begin
    select coalesce(jsonb_object_agg(p->>'permissionKey',p->'allowed'),'{}'::jsonb) into flags
    from jsonb_array_elements(grants->'permissions') p;
    if auth.uid() is null or flags->'use_aura_assistant' is distinct from 'true'::jsonb then
        raise exception 'AURA_FORBIDDEN' using errcode='42501';
    end if;
    return jsonb_build_object('id',auth.uid(),'username',grants->>'username','role',grants->>'role',
        'auraEnabled',true,'inventory',coalesce(flags->>'view_drive'='true',false),
        'history',false,'drafts',false,'socReserves',coalesce(flags->>'view_office'='true',false),
        'socOpenOrders',coalesce(flags->>'view_office'='true',false),
        'docks',coalesce(flags->>'view_docks'='true',false));
end $fn$;


CREATE OR REPLACE FUNCTION prod_private.lock_roster_member_v159()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
    perform pg_advisory_xact_lock(hashtextextended('prod_'||'bloomscapes:user-directory',0));
    if tg_op='DELETE' or (tg_op='UPDATE' and old.username<>new.username) then
        if exists(select from public.prod_gnc_00_core_users where reports_to=old.username) then
            raise exception 'Reassign direct reports before changing a leader' using errcode='23503';
        end if;
        if tg_op='DELETE' then return old; end if;
    end if;
    new.role:=prod_private.roster_role_v159(new.role);
    if tg_op='INSERT' or old.role<>new.role then new.tier_level:=prod_private.org_tier_v160(new.role); end if;
    if tg_op='INSERT' and new.role='crew' then
        new.disabled_at:=statement_timestamp();
        new.must_change_password:=true;
    end if;
    if new.role='rep' and (tg_op='INSERT' or old.role<>new.role) then
        new.request_rep_policy:=jsonb_build_object('view_all',false,'reps',jsonb_build_object(new.username,true));
    end if;
    if btrim(new.department) in ('10','20','40','60') or btrim(new.department)=new.department_name then
        new.department:='';
    end if;
    if new.department_name='Inventory' and new.default_farm='10-PH' and new.role='eval'
        and (new.department='' or (tg_op='UPDATE' and old.department_name is null and old.department=new.department))
    then new.department:='156';
    end if;
    if (new.tier_level=0)<>(new.username='dylan_collyge' and new.role='super-admin')
        or (new.reports_to is not null and not exists(select from public.prod_gnc_00_core_users
            where username=new.reports_to and tier_level<new.tier_level and id<>new.id for share))
        or exists(select from public.prod_gnc_00_core_users where reports_to=new.username and tier_level<=new.tier_level)
    then raise exception 'A supervisor must be above every direct report' using errcode='23514'; end if;
    return new;
end $function$;

CREATE OR REPLACE FUNCTION prod_private.lock_roster_role_v159()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
    new.role:=prod_private.roster_role_v159(new.role);
    if tg_op='INSERT' and new.role='rep' and new.module_toggles='{}' and new.sub_feature_toggles='{}' then
        select jsonb_object_agg(module,module in ('drive','av','historical-requests','docks'))
        into new.module_toggles from prod_private.prod_roster_module_fields_v1();
        new.sub_feature_toggles:='{
          "drive.item-detail":true,"drive.create-request":true,"drive.upload-photos":false,
          "drive.edit-evaluation":false,"drive.mark-done":false,"drive.unlock-row":false,
          "drive.reassign-eval":false,"drive.stage-reclass":false,"drive.edit-hold-stop":false,
          "av.photo-gallery":true,"av.flyer-folders":true,"av.create-request":true,"av.edit-evaluation":false,
          "historical-requests.archive":true,"historical-requests.request-evidence":true,
          "docks.browse":true,"docks.approve-location":true,"docks.private-photos":false,"docks.swap-location":false,
          "request.view-all-requests":false,"managers.run-script":false,"managers.roster":false
        }'::jsonb;
    end if;
    return new;
end $function$;

CREATE OR REPLACE FUNCTION public.upsert_user_roster_access_v1(p_id integer, p_revision bigint, p_role text, p_primary_farm text, p_farms jsonb, p_modules jsonb, p_features jsonb, p_contact jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '2s'
AS $function$
declare target public.prod_gnc_00_core_users:=prod_private.org_target_v160(p_id,p_revision);
    edited public.prod_gnc_00_core_users:=prod_private.org_contact_v160(target,p_contact-array['username','tier_level']);
    base public.ph_role_auto_configs; farms text[];
begin
    select * into base from public.ph_role_auto_configs where role=prod_private.roster_role_v159(p_role)
        and role<>'super-admin' for share;
    if base.role is null then raise exception 'Choose an editable role' using errcode='22023'; end if;
    p_farms:=prod_private.prod_roster_validate_flags_v1(p_farms,'farm');
    p_modules:=prod_private.prod_roster_validate_flags_v1(p_modules,'module');
    p_features:=prod_private.prod_roster_validate_flags_v1(p_features,'feature');
    if p_contact ?| array['username','tier_level'] and not prod_private.prod_roster_admin_v1() then
        raise insufficient_privilege;
    end if;
    if p_contact?'username' and p_contact->>'username' is distinct from target.username then
        perform prod_private.roster_rename_v222(target,lower(btrim(p_contact->>'username')));
    end if;
    if p_contact?'tier_level' then
        if not coalesce(p_contact->>'tier_level' in ('1','2','3','4','5','6'),false) then raise exception 'Invalid tier'; end if;
        edited.tier_level:=(p_contact->>'tier_level')::smallint;
    end if;
    farms:=prod_private.prod_roster_effective_farms_v1(base.farm_toggles||p_farms);
    if not coalesce(p_primary_farm=any(farms),false) then
        raise exception 'Choose a primary farm from the enabled farms' using errcode='22023';
    end if;
    perform prod_private.org_ceiling_v160(target,base,farms,p_modules,p_features,edited.reports_to,p_primary_farm);
    update public.prod_gnc_00_core_users u set tier_level=edited.tier_level,role=base.role,allowed_farms=farms,default_farm=p_primary_farm,
        user_farm_overrides=p_farms,user_module_overrides=p_modules,user_sub_feature_overrides=p_features,
        roster_revision=u.roster_revision+1,department=edited.department,department_name=edited.department_name,
        reports_to=edited.reports_to,display_name=edited.display_name,first_name=edited.first_name,last_name=edited.last_name,
        initials=edited.initials,job_title=edited.job_title,salesrepid=edited.salesrepid,fax=edited.fax,
        cell_phone=edited.cell_phone,work_phone=edited.work_phone,home_phone=edited.home_phone,extension=edited.extension,
        email=edited.email,street_address=edited.street_address,address_line_2=edited.address_line_2,city=edited.city,
        state=edited.state,postal_code=edited.postal_code,spouse_name=edited.spouse_name,spouse_phone=edited.spouse_phone,
        emergency_contact_name=edited.emergency_contact_name,emergency_contact_phone=edited.emergency_contact_phone,
        emergency_contact_relation=edited.emergency_contact_relation,notes=edited.notes where u.id=p_id;
    perform prod_private.roster_project_v222(p_id,prod_private.roster_delta_v222(
        target.user_module_overrides||target.user_sub_feature_overrides,p_modules||p_features)
        ||case when base.role<>target.role then base.module_toggles||base.sub_feature_toggles else '{}' end);
    return (select to_jsonb(r) from public.v_user_roster_access r where r.roster_id=p_id);
end $function$;

create or replace function prod_private.roster_created_profile_v222(target public.prod_gnc_00_core_users, fields jsonb)
returns void language plpgsql set search_path='' as $$
declare flags jsonb; contact jsonb; rev bigint;
begin
    select jsonb_object_agg(code,(fields->'farms')?code) into flags
    from unnest(array['10-PH','20-TX','40-NC','60-HL']) code;
    contact:=fields-array['display_name','username','email','role','default_farm','division','active','farms'];
    perform public.upsert_user_roster_access_v1(target.id,target.roster_revision,target.role,target.default_farm,
        flags,'{}','{}',contact);
    select roster_revision into strict rev from public.prod_gnc_00_core_users where id=target.id;
    if (fields->>'active'='Yes') is distinct from (target.disabled_at is null) then
        perform public.prod_set_roster_account_status_v1(target.id,rev,fields->>'active'='Yes');
    end if;
end $$;
revoke all on function prod_private.roster_created_profile_v222(public.prod_gnc_00_core_users,jsonb) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.create_user_enrollment_link_v1(p_fields jsonb, p_command uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '2s'
AS $function$
declare
    created jsonb; projection text:=current_setting('app.directory_projection',true);
    prior text:=current_setting('app.directory_owner',true);
    target public.prod_gnc_00_core_users;
    contact_email text:=nullif(btrim(p_fields->>'email'),'');
begin
    if not prod_private.prod_roster_admin_v1() then raise insufficient_privilege; end if;
    if contact_email is not null and contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        raise exception 'Enter a valid contact email' using errcode='22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('prod_'||'bloomscapes:user-directory',0));
    if exists(select from prod_private.prod_directory_create_receipts where command_id=p_command) then
        raise exception 'Account creation was already confirmed' using errcode='23505';
    end if;
    perform set_config('app.directory_projection','core',true);
    perform set_config('app.directory_owner','directory',true);
    created:=prod_private.prod_directory_create_user(p_fields-array['active','tier_level','reports_to','farms',
        'job_title','work_phone','extension','cell_phone','department_number','salesrepid'],p_command);
    perform set_config('app.directory_projection',coalesce(projection,''),true);
    perform set_config('app.directory_owner',coalesce(prior,''),true);
    update public.prod_gnc_00_core_users set email=contact_email
    where id=(created->>'id')::integer returning * into strict target;
    if p_fields?'farms' then
        perform prod_private.roster_created_profile_v222(target,p_fields);
        select * into strict target from public.prod_gnc_00_core_users where id=target.id;
    end if;
    if target.disabled_at is not null then
        return jsonb_build_object('username',target.username,'roster_id',target.id,'is_active',false);
    end if;
    return prod_private.enrollment_issue_v1(target,auth.uid(),false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.prod_save_roster_role_v1(p_role text, p_revision bigint, p_farms jsonb, p_modules jsonb, p_features jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare saved public.ph_role_auto_configs; normalized text:=lower(btrim(p_role)); prior jsonb;
begin
    if not prod_private.prod_roster_admin_v1() or normalized='super-admin' then
        raise exception 'Role management required' using errcode='42501';
    end if;
    p_farms:=prod_private.prod_roster_validate_flags_v1(p_farms,'farm');
    p_modules:=prod_private.prod_roster_validate_flags_v1(p_modules,'module');
    p_features:=prod_private.prod_roster_validate_flags_v1(p_features,'feature');
    if cardinality(prod_private.prod_roster_effective_farms_v1(p_farms))=0 then
        raise exception 'Enable at least one farm' using errcode='22023';
    end if;
    select module_toggles||sub_feature_toggles into prior from public.ph_role_auto_configs where role=normalized;
    if p_revision is null then
        insert into public.ph_role_auto_configs(role,farm_toggles,module_toggles,sub_feature_toggles)
        values(normalized,p_farms,p_modules,p_features) returning * into saved;
    else
        update public.ph_role_auto_configs r set farm_toggles=p_farms,module_toggles=p_modules,
            sub_feature_toggles=p_features,revision=r.revision+1
        where role=normalized and revision=p_revision returning * into saved;
    end if;
    if saved.role is null then raise exception 'Role changed. Refresh and retry.' using errcode='40001'; end if;
    perform prod_private.roster_project_v222(u.id,prod_private.roster_delta_v222(
        prior||u.user_module_overrides||u.user_sub_feature_overrides,
        p_modules||p_features||u.user_module_overrides||u.user_sub_feature_overrides))
    from public.prod_gnc_00_core_users u where u.role=saved.role and u.id<>1;
    return to_jsonb(saved);
end $function$;

do $grant$
declare
    u public.prod_gnc_00_core_users;
    before_access public.user_access;
    after_access public.user_access;
    ignored text[]:=array['use_aura_assistant','revision','updated_at','roster_effective_sub_features','roster_contact_revision'];
begin
    select * into strict u from public.prod_gnc_00_core_users where username='josh_ringleb'
        and id=8 and role='rep' and disabled_at is null and default_farm='20-TX' for update;
    select * into strict before_access from public.user_access where username=u.username and profile_id=u.auth_user_id
        and roster_is_active and make_request='Y' and sales_rep_access->>'josh_ringleb'='Y' for update;
    update public.prod_gnc_00_core_users set user_sub_feature_overrides=user_sub_feature_overrides||'{"managers.aura":true}',
        roster_revision=roster_revision+1 where id=u.id;
    update public.user_access set use_aura_assistant='Y',revision=revision+1,updated_at=statement_timestamp()
    where username=u.username and profile_id=u.auth_user_id returning * into strict after_access;
    if after_access.use_aura_assistant is distinct from 'Y'
        or to_jsonb(after_access)-ignored is distinct from to_jsonb(before_access)-ignored
        or not exists(select from public.prod_gnc_00_core_users where id=u.id and role=u.role
            and allowed_farms=u.allowed_farms and default_farm=u.default_farm and disabled_at is null
            and request_rep_policy=u.request_rep_policy and user_module_overrides=u.user_module_overrides)
    then raise exception 'Unexpected roster change'; end if;
end $grant$;
commit;
