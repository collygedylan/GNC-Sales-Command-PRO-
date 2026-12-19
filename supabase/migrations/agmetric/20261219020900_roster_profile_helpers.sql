begin;
set local lock_timeout='2s';
set local statement_timeout='8s';
create or replace function prod_private.roster_delta_v222(before_flags jsonb, after_flags jsonb)
returns jsonb language sql immutable set search_path='' as $$
    select coalesce(jsonb_object_agg(key,true),'{}') from jsonb_object_keys(before_flags||after_flags) key
    where before_flags->key is distinct from after_flags->key
$$;
revoke all on function prod_private.roster_delta_v222(jsonb,jsonb) from public,anon,authenticated;
create or replace function prod_private.roster_rename_v222(target public.prod_gnc_00_core_users, handle text)
returns void language plpgsql set search_path='' as $$
declare origin text:=current_setting('app.directory_origin',true);
    prior text:=current_setting('app.directory_owner',true);
begin
    if not prod_private.prod_roster_admin_v1() or target.id=1 or target.auth_user_id=auth.uid()
        or handle is null or length(handle)>64 or handle !~ '^[a-z0-9]+(_[a-z0-9]+)+$'
        or exists(select from public.user_access where username=handle)
        or exists(select from public.ph_app_users where username=handle)
        or exists(select from public.prod_gnc_00_core_users where username=handle
            or request_rep_policy->'reps'?target.username and id<>target.id)
    then raise exception 'Username unavailable or linked to another account'; end if;
    perform set_config('app.directory_origin','app',true);
    perform set_config('app.directory_owner','directory',true);

    update public.profiles set username=handle where username=target.username and id=target.auth_user_id;
    update public.user_access set username=handle where username=target.username
        and (profile_id=target.auth_user_id or profile_id is null);
    update public.ph_app_users set username=handle where username=target.username;
    perform prod_private.prod_directory_save_user(target.id,jsonb_build_object('username',handle),
        jsonb_build_object('username',target.username),false);
    update public.prod_gnc_00_core_users set request_rep_policy=jsonb_set(request_rep_policy,'{reps}',
        ((request_rep_policy->'reps')-target.username)||jsonb_build_object(handle,request_rep_policy->'reps'->target.username))
    where id=target.id and request_rep_policy->'reps'?target.username;
    perform set_config('app.directory_origin',coalesce(origin,''),true);
    perform set_config('app.directory_owner',coalesce(prior,''),true);
exception when foreign_key_violation then
    raise exception 'Reassign linked records before changing this username' using errcode='23503';
end $$;
revoke all on function prod_private.roster_rename_v222(public.prod_gnc_00_core_users,text) from public,anon,authenticated;
create or replace function prod_private.roster_projection_fields_v222()
returns table(feature text,field text) language sql immutable set search_path='' as $$
    values
        ('managers.aura','use_aura_assistant'),
        ('drive.edit-any-row','edit_any_row'),
        ('request.view-all-requests','view_all_requests'),
        ('request.make-request','make_request'),
        ('request.can-make-request','can_make_request'),
        ('request.request-all-reps','request_all_reps'),
        ('drive.edit-assigned-rows-only','edit_assigned_rows_only'),
        ('drive.can-edit-assigned-items','can_edit_assigned_items'),
        ('av.flyer-folders','flyer_folder_access'),
        ('sales.can-manage-flyers','can_manage_flyers'),
        ('sales.create-project','create_project'),
        ('request.approve-suspend-tags','approve_suspend_tags'),
        ('managers.manage-tables','manage_tables'),
        ('managers.view-nursery-command-tables','view_nursery_command_tables'),
        ('drive.submit-reclass','submit_reclass'),
        ('request.complete-suspend-tag','complete_suspend_tag'),
        ('managers.manage-user-access','manage_user_access'),
        ('drive.use-weather-hold-risk-tools','use_weather_hold_risk_tools'),
        ('request.view-all-suspend','view_all_suspend'),
        ('request.own-requests','request_default_scope'),
        ('request.own-suspend','suspend_default_scope'),
        ('grower-inspections.grower','view_grower_tab'),
        ('grower-inspections.edit-inspections','edit_grower_inspections'),
        ('grower-inspections.view-grower-in-drive','view_grower_in_drive'),
        ('grower-inspections.edit-note-for-grower','edit_note_for_grower'),
        ('grower-inspections.pest','view_pest_control_tab'),
        ('grower-inspections.review-pest-diagnostics','review_pest_diagnostics'),
        ('grower-inspections.edit-scout-reports','edit_scout_reports'),
        ('shipping.can-assign-shipping','can_assign_shipping'),
        ('docks.can-assign-docks','can_assign_docks'),
        ('tagging','can_access_tagging'),
        ('tagging.can-manage-tag-room','can_manage_tag_room'),
        ('traffic','access_traffic')
$$;
revoke all on function prod_private.roster_projection_fields_v222() from public,anon,authenticated;

create or replace function prod_private.roster_write_access_v222(handle text,next_access public.user_access)
returns void language plpgsql set search_path='' as $$
begin
    update public.user_access set
        use_aura_assistant=next_access.use_aura_assistant,
        edit_any_row=next_access.edit_any_row,
        view_all_requests=next_access.view_all_requests,
        make_request=next_access.make_request,
        can_make_request=next_access.can_make_request,
        request_all_reps=next_access.request_all_reps,
        edit_assigned_rows_only=next_access.edit_assigned_rows_only,
        can_edit_assigned_items=next_access.can_edit_assigned_items,
        flyer_folder_access=next_access.flyer_folder_access,
        can_manage_flyers=next_access.can_manage_flyers,
        create_project=next_access.create_project,
        approve_suspend_tags=next_access.approve_suspend_tags,
        manage_tables=next_access.manage_tables,
        view_nursery_command_tables=next_access.view_nursery_command_tables,
        submit_reclass=next_access.submit_reclass,
        complete_suspend_tag=next_access.complete_suspend_tag,
        manage_user_access=next_access.manage_user_access,
        use_weather_hold_risk_tools=next_access.use_weather_hold_risk_tools,
        view_all_suspend=next_access.view_all_suspend,
        request_default_scope=next_access.request_default_scope,
        suspend_default_scope=next_access.suspend_default_scope,
        view_grower_tab=next_access.view_grower_tab,
        edit_grower_inspections=next_access.edit_grower_inspections,
        view_grower_in_drive=next_access.view_grower_in_drive,
        edit_note_for_grower=next_access.edit_note_for_grower,
        view_pest_control_tab=next_access.view_pest_control_tab,
        review_pest_diagnostics=next_access.review_pest_diagnostics,
        edit_scout_reports=next_access.edit_scout_reports,
        can_assign_shipping=next_access.can_assign_shipping,
        can_assign_docks=next_access.can_assign_docks,
        can_access_tagging=next_access.can_access_tagging,
        can_manage_tag_room=next_access.can_manage_tag_room,
        access_traffic=next_access.access_traffic,
        display_name=next_access.display_name,revision=revision+1,updated_at=statement_timestamp()
    where username=handle;

end $$;
revoke all on function prod_private.roster_write_access_v222(text,public.user_access) from public,anon,authenticated;

create or replace function prod_private.roster_project_v222(member integer, changed jsonb)
returns void language plpgsql set search_path='' as $$
declare
    u public.prod_gnc_00_core_users;
    features jsonb;
    delta jsonb;
    a public.user_access;
    next_access public.user_access;
begin
    select * into strict u from public.prod_gnc_00_core_users where id=member;
    select r.module_toggles||r.sub_feature_toggles||u.user_module_overrides||u.user_sub_feature_overrides
    into strict features from public.ph_role_auto_configs r where r.role=u.role;
    if changed?'request.view-all-requests' and u.role not in ('super-admin','admin','manager') then
        update public.prod_gnc_00_core_users set request_rep_policy=coalesce(u.request_rep_policy,'{}')||
            jsonb_build_object('view_all',coalesce(features->'request.view-all-requests','false'::jsonb))
        where id=member and request_rep_policy->'view_all' is distinct from
            coalesce(features->'request.view-all-requests','false'::jsonb);
    end if;
    select * into a from public.user_access where username=u.username and
        (profile_id=u.auth_user_id or profile_id is null) for update;
    if not found then return; end if;
    select jsonb_object_agg(field,case when field in ('request_default_scope','suspend_default_scope')
        then case when features->feature='true' then 'OWN' else 'ALL' end
        when features->feature='true' or (field='use_aura_assistant' and u.role in ('admin','super-admin'))
        then 'Y' else 'N' end)
    into delta from prod_private.roster_projection_fields_v222() where changed?feature;
    next_access:=jsonb_populate_record(a,coalesce(delta,'{}')||jsonb_build_object('display_name',u.display_name));
    if next_access is not distinct from a then return; end if;
    perform prod_private.roster_write_access_v222(u.username,next_access);
end $$;
revoke all on function prod_private.roster_project_v222(integer,jsonb) from public,anon,authenticated;
commit;
