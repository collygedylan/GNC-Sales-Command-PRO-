begin;
set local statement_timeout='12s';
set local lock_timeout='2s';
select set_config('request.jwt.claim.sub',(select auth_user_id::text from public.prod_gnc_00_core_users where id=1),true) is not null as admin;set local role authenticated;
do $test$
declare result jsonb; r public.v_user_roster_access; saved jsonb;
begin
 result:=public.create_user_enrollment_link_v1('{"display_name":"QA Roster","username":"qa_roster_testzz","role":"rep","default_farm":"20-TX","division":"20-TX","active":"No","tier_level":"4","reports_to":"dylan_collyge","farms":["10-PH","20-TX"],"email":"qatest@example.invalid","department_number":"123","salesrepid":"Q9","work_phone":"123","extension":"54","cell_phone":"678","job_title":"Test title"}',gen_random_uuid());
 select * into strict r from public.v_user_roster_access where username='qa_roster_testzz';
 if r.is_active or r.farm<>'20-TX' or r.tier_level<>4 or cardinality(r.effective_farms)<>2 or r.extension<>'54' then raise exception 'profile mismatch'; end if;
 saved:=public.upsert_user_roster_access_v1(r.roster_id,r.revision,r.role,r.farm,r.user_farm_overrides,'{"drive":false}',
 '{"managers.aura":true,"drive.edit-spec":true,"request.view-all-requests":true,"drive.edit-any-row":true}',
 '{"username":"qa_roster_newzz","tier_level":"5","work_phone":"999","department_number":"124","job_title":"New title"}');
 if saved->>'username'<>'qa_roster_newzz' or saved->>'tier_level'<>'5' or saved->>'phone'<>'999'
 or saved#>>'{effective_sub_features,drive.edit-spec}' is distinct from 'true' then raise exception 'save mismatch'; end if;
end $test$;
reset role;
select u.username,u.disabled_at is null as active,u.default_farm,u.tier_level,u.department,u.job_title,a.edit_any_row,a.use_aura_assistant,a.view_all_requests,p.roster_contact->>'work_phone' phone,
exists(select from public.prod_user_controls_roster where username=u.username) as directory
from prod_gnc_00_core_users u left join user_access a using(username) left join ph_app_users p using(username) where u.username like 'qa_roster%';
select set_config('request.jwt.claim.sub',(select auth_user_id::text from public.prod_gnc_00_core_users where id=1),true) is not null as admin;set local role authenticated;
do $test$
declare r public.v_user_roster_access; result jsonb;
begin
    select * into strict r from public.v_user_roster_access where username='josh_ringleb';
    begin
        perform public.upsert_user_roster_access_v1(r.roster_id,r.revision-1,r.role,r.farm,r.user_farm_overrides,'{}','{}','{}');
        raise exception 'stale revision accepted';
    exception when serialization_failure then null; end;
    begin
        perform public.upsert_user_roster_access_v1(r.roster_id,r.revision,r.role,r.farm,r.user_farm_overrides,'{}','{}','{"username":"dylan_collyge"}');
        raise exception 'reserved username accepted';
    exception when raise_exception then
        if sqlerrm<>'Username unavailable or linked to another account' then raise; end if;
    end;
    begin
        perform public.upsert_user_roster_access_v1(r.roster_id,r.revision,r.role,r.farm,r.user_farm_overrides,'{}','{}','{"tier_level":"0"}');
        raise exception 'tier 0 accepted';
    exception when raise_exception then
        if sqlerrm<>'Invalid tier' then raise; end if;
    end;
    select * into strict r from public.v_user_roster_access where username='qa_roster_newzz';
    result:=public.upsert_user_roster_access_v1(r.roster_id,r.revision,r.role,'40-NC',
        '{"10-PH":true,"20-TX":true,"40-NC":true,"60-HL":true}',r.user_module_overrides,'{"managers.aura":false}','{}');
    if result#>>'{effective_sub_features,managers.aura}' is distinct from 'false'
        or jsonb_array_length(result->'effective_farms')<>4 or result->>'farm'<>'40-NC' then
        raise exception 'revoke or farms failed';
    end if;
end $test$;
reset role;
select set_config('request.jwt.claim.sub',(select auth_user_id::text from public.prod_gnc_00_core_users where id=1),true) is not null as admin;set local role authenticated;
do $test$
declare r public.v_role_auto_configs; s jsonb;
begin
 select * into strict r from public.v_role_auto_configs where role='rep';
 s:=public.prod_save_roster_role_v1('rep',r.revision,r.farm_toggles,r.module_toggles||'{"walkie":true}',r.sub_feature_toggles||'{"managers.aura":false,"drive.edit-spec":true}');
 if s#>>'{module_toggles,walkie}' is distinct from 'true' then raise exception 'rep role discarded'; end if;
end $test$;
reset role;
select count(*) as reps, count(*) filter(where use_aura_assistant='Y') enabled,count(*) filter(where roster_effective_sub_features->>'drive.edit-spec'='true') as spec from user_access where role='REP' and roster_is_active;
select set_config('request.jwt.claim.sub',(select auth_user_id::text from prod_gnc_00_core_users where username='josh_ringleb'),true) is not null as signed;
set local role authenticated;
select public.prod_gnc_bloomscapes_aura_access()-'id' as capability;
select public.prod_gnc_bloomscapes_aura_read('inventory','{"farm":"20-TX","itemcode":"QA-NO-MATCH-222"}')->'matchedRows' as rows;
reset role;
select set_config('request.jwt.claim.sub',(select auth_user_id::text from prod_gnc_00_core_users where role='rep' and username<>'josh_ringleb' and disabled_at is null and auth_user_id is not null and not must_change_password limit 1),true) is not null as negative;
set local role authenticated;
do $test$ begin perform public.prod_gnc_bloomscapes_aura_access(); raise exception 'ungranted rep allowed'; exception when insufficient_privilege then if sqlerrm<>'AURA_FORBIDDEN' then raise; end if; end $test$;
reset role;
select u.username,u.role,u.default_farm,u.disabled_at is null active,a.use_aura_assistant,a.make_request,a.sales_rep_access->>'josh_ringleb' as self_request from public.prod_gnc_00_core_users u join public.user_access a on a.username=u.username where u.username='josh_ringleb';
select set_config('request.jwt.claim.sub',(select auth_user_id::text from public.prod_gnc_00_core_users where id=1),true) is not null as admin;set local role authenticated;
do $test$
declare r public.v_user_roster_access; result jsonb; role_row public.v_role_auto_configs;
begin
    select * into strict r from public.v_user_roster_access where username='qa_roster_newzz';
    result:=public.upsert_user_roster_access_v1(r.roster_id,r.revision,r.role,r.farm,r.user_farm_overrides,
        '{"drive":false,"walkie":true}', '{"managers.aura":true,"drive.edit-any-row":true,"request.view-all-requests":true,"request.make-request":true,"request.can-make-request":true,"request.request-all-reps":true,"drive.edit-assigned-rows-only":true,"drive.can-edit-assigned-items":true,"av.flyer-folders":true,"sales.can-manage-flyers":true,"sales.create-project":true,"request.approve-suspend-tags":true,"managers.manage-tables":true,"managers.view-nursery-command-tables":true,"drive.submit-reclass":true,"request.complete-suspend-tag":true,"managers.manage-user-access":true,"drive.use-weather-hold-risk-tools":true,"request.view-all-suspend":true,"request.own-requests":true,"request.own-suspend":true,"grower-inspections.grower":true,"grower-inspections.edit-inspections":true,"grower-inspections.view-grower-in-drive":true,"grower-inspections.edit-note-for-grower":true,"grower-inspections.pest":true,"grower-inspections.review-pest-diagnostics":true,"grower-inspections.edit-scout-reports":true,"shipping.can-assign-shipping":true,"docks.can-assign-docks":true,"tagging.can-manage-tag-room":true}'::jsonb||
        '{"drive.edit-spec":true,"drive.edit-caliper":true,"drive.edit-loc-match":true,"drive.edit-av-note":true,
          "drive.edit-eval-notes":true,"drive.edit-grower-notes":true,"drive.edit-pul":true,"drive.edit-priority":true,
          "drive.upload-photos":true,"drive.delete-photos":true,"drive.edit-hold-stop":true,"drive.mark-done":true,
          "drive.unlock-row":true,"docks.checker":true,"docks.inspector":true,"docks.swap-location":true,
          "managers.bloom-picker":true}', '{"display_name":"Updated QA","cell_phone":"222","extension":"98","salesrepid":"S12"}');
    if result#>>'{effective_modules,drive}' is distinct from 'false' or result#>>'{effective_sub_features,drive.edit-caliper}' is distinct from 'true'
        or result->>'name'<>'Updated QA' or result->>'extension'<>'98' then raise exception 'toggle roundtrip failed'; end if;
    select * into strict role_row from public.v_role_auto_configs where role='rep';
    perform public.prod_save_roster_role_v1('rep',role_row.revision,role_row.farm_toggles,role_row.module_toggles,
        role_row.sub_feature_toggles||'{"managers.aura":true}');
    if not exists(select from public.v_user_roster_access where role='rep' and username<>'josh_ringleb'
        and username<>'qa_roster_newzz' and effective_sub_features->>'managers.aura'='true')
        then raise exception 'missing cascade'; end if;
end $test$;
reset role;
select a.use_aura_assistant,a.can_edit_all_rows,a.edit_any_row,a.view_all_requests,a.request_default_scope,a.submit_reclass,
    a.edit_assigned_rows_only,a.complete_suspend_tag,a.can_assign_docks,a.can_manage_tag_room,a.manage_tables,a.manage_user_access,
    a.view_pest_control_tab,a.view_all_suspend,a.review_pest_diagnostics,a.display_name from user_access a where username='qa_roster_newzz';

rollback;
