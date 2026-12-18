-- All workflow storage is private. Old clients continue using the original SOC and progress contracts.
create table if not exists prod_private.shipping218_history (
 id bigint generated always as identity primary key, farm text not null, trip text not null,
 stop text not null, line text not null, actor text not null, stage text not null,
 field text not null, old_value text, new_value text not null, note text not null,
 changed_at timestamptz not null default clock_timestamp()
);
create index if not exists shipping218_history_trip on prod_private.shipping218_history(farm,trip,id desc);
create table if not exists prod_private.shipping218_state (
 farm text not null, trip text not null, stop text not null, line text not null,
 data jsonb not null, primary key(farm,trip,stop,line)
);
create table if not exists prod_private.shipping218_alias (
 farm text not null, uid text not null, line text not null, primary key(farm,uid)
);
create index if not exists shipping218_identity on prod_private.shipping218_alias(farm,line);
alter table prod_private.shipping218_history enable row level security;
alter table prod_private.shipping218_state enable row level security;
alter table prod_private.shipping218_alias enable row level security;
revoke all on prod_private.shipping218_state,prod_private.shipping218_history,prod_private.shipping218_alias from public,anon,authenticated,service_role;
grant select on prod_private.shipping218_history,prod_private.shipping218_state,prod_private.shipping218_alias to service_role;

create function prod_private.shipping218_orders(f text,t text)
returns table(uid text,trip text,stop text,line text,detail jsonb)
language sql stable set search_path='' as $$
 with src as (
 select s.*, upper(trim(tripnumber)) tr, coalesce(nullif(trim(stopnumber),''),nullif(trim(drop_number),''),'?') st,
 case when trim(itemcode) ~ '^\d+\.\d+\.$' then trim(itemcode)||'1' else upper(rtrim(trim(itemcode),'.')) end sku,
 regexp_replace(upper(trim(locationcode)),'(^|[. ])(BAY[ .]*)?000$','') loc,
 regexp_replace(upper(trim(lotcode)),'^[0-9]{2}\.','') lotkey
 from public.prod_gnc_soc_orders_reserves s
 where warehouse_id=f and record_kind='ORDER' and nullif(trim(tripnumber),'') is not null
 and (t is null or upper(trim(tripnumber))=t) and nullif(trim(cancel_reason),'') is null
 and lower(coalesce(status,'')) not in ('deleted','cancelled','canceled','closed')
 ), keys as (
 select *,jsonb_build_array(f,tr,st,sku,loc,transactionnumber,lotkey)::text k from src
 ), numbered as (
 select *,case when count(*) over(partition by k)>1 then k||unique_id else k end ident from keys
 )
 select unique_id,tr,st,ident,jsonb_build_object('dock',substring(dock from '[0-9]+'),'item',sku,'loc',locationcode,
 'name',commonname,'customer',customername,'qty',quantityordered,'lot',lotkey,'tag',tagcode,
 'owner',coalesce(nullif(eval_user,''),nullif(assigned_to,''),nullif(assignedto,'')),
 'credit',concat_ws(' ',holdstopcode,holdstopreason) ~* 'credit|^CR( |$)',
 'closed',coalesce(suspend_completed,false) or coalesce(suspend_candidate_state in ('approved','fulfilled'),false),
 'esp',coalesce(upper(trim(suspend)) in ('ESP','SUSPEND','SUSPENDED') or locationcode='0.00.111',false))
 from numbered
$$;

insert into prod_private.shipping218_alias
select f,uid,line from unnest(array['10-PH','20-TX','40-NC','60-HL']) f
cross join lateral prod_private.shipping218_orders(f,null) on conflict do nothing;

create function prod_private.shipping218_rows(f text,t text) returns setof jsonb
language sql stable set search_path='' as $$
 select o.detail||jsonb_build_object('id',o.uid,'trip',o.trip,'stop',o.stop,'key',o.line,
 'team',jsonb_build_object('checker',d.checker,'inspector',d.inspector),
 'load',case when traffic.dock_number is not null and traffic.dock_number is distinct from a.data->>'trafficDock'
  then coalesce(a.data,'{}')||jsonb_build_object('dock',traffic.dock_number,'trafficDock',traffic.dock_number,'keyed','N','dockAck',null)
  else coalesce(a.data,'{}') end,'drop',coalesce(b.data,'{}'),'work',coalesce(c.data,'{}'),
 'verified',coalesce(r.checked,false),'inspected',coalesce(r.inspected,false),
 'externalIssue',r.issue,'closed', (o.detail->>'closed')::boolean or coalesce(r.done,false),
 'owner',coalesce(nullif(o.detail->>'owner',''),i.owner),'valid',i.valid)
 from prod_private.shipping218_orders(f,t) o
 left join public.ph_traffic_dock_checkins traffic on traffic.farm_code=f and traffic.trip_number=o.trip
 left join public.prod_gnc_dock_trip_progress d on d.farm_code=f and d.tripnumber=o.trip
 left join prod_private.shipping218_state a on (a.farm,a.trip,a.stop,a.line)=(f,o.trip,'','')
 left join prod_private.shipping218_state b on (b.farm,b.trip,b.stop,b.line)=(f,o.trip,o.stop,'')
 left join prod_private.shipping218_state c on (c.farm,c.trip,c.stop,c.line)=(f,o.trip,o.stop,o.line)
 left join lateral (
 select bool_or(p.checker_done) checked,bool_or(p.inspector_done) inspected,bool_or(w.status='completed') done,
 max(coalesce(nullif(x.issue_note,''),'Open issue')) filter(where lower(x.issue_state)='open') issue
 from (select o.uid u union select uid from prod_private.shipping218_alias where farm=f and line=o.line) z
 left join public.prod_ph_dock_item_status p on p.farm_code=f and p.unique_id=z.u
 left join prod_private.prod_suspend_workflows w on w.source_uid=z.u and f='10-PH'
 left join public.prod_ph_dock_issue_status x on x.issue_source_unique_id=z.u
 ) r on true
 left join lateral (
 select count(*)>0 valid,case when count(distinct m.assignedto)=1 then min(m.assignedto) end owner
 from public.prod_ph_inventory_row_assignments m where m.farm_code=f and m.itemcode=o.detail->>'item' and m.locationcode=o.detail->>'loc'
 and m.present_in_drive and (o.detail->>'lot' is null or regexp_replace(upper(trim(m.lotcode)),'^[0-9]{2}\.', '')=o.detail->>'lot')
 ) i on true
$$;

create function prod_private.shipping218_blocked(r jsonb) returns boolean
language sql immutable set search_path='' as $$
 select (r->>'esp')::boolean and not (r->>'closed')::boolean or r->>'externalIssue' is not null
 or coalesce(r#>>'{work,issue}','')<>'' or coalesce(r#>>'{work,help}','')='Y'
$$;

create function prod_private.shipping218_stage(k text) returns text
language sql immutable set search_path='' as $$
 select case
 when k in ('dock','keyed','dockAck','ptr','initials','set','dot','batch','early','final','checker','puller','inspector') then 'PTR & Docks'
 when k in ('range','scan','missing','returned','ack','ready','arrived') then 'Order Pulling'
 when k in ('verified','issue','help','checkedQty','checking','checked','racks','shelves','rackType') then 'Checker Copy'
 when k in ('inspected','approved') then 'Inspection'
 when k in ('loading','loaded') then 'Loading Crew'
 when k in ('pickQty','backorder','added','removed','consult','freight','charge','printed','confirmed') then 'Pick Confirm'
 end
$$;

create function prod_private.shipping218_authorize(a public.prod_gnc_00_core_users,f text,r jsonb,k text,v text)
returns void language plpgsql set search_path='' as $$
declare
 flags jsonb:=prod_private.prod_dock_pipeline_permissions(a,f);
 supervisor boolean:=a.username='dylan_collyge' or a.role in ('admin','super-admin','administrator');
 power boolean:=supervisor or exists(select 1 from public.prod_user_access where profile_id=a.auth_user_id and active and edit_any_row='Y');
 manager boolean:=prod_private.prod_shipping_can(f,'shipping');
 checker boolean:=coalesce(r#>>'{load,checker}',r#>>'{team,checker}')=a.username;
 inspector boolean:=coalesce(r#>>'{load,inspector}',r#>>'{team,inspector}')=a.username;
 allowed boolean;
begin
 allowed:=case prod_private.shipping218_stage(k)
 when 'PTR & Docks' then supervisor or manager or (k='dock' and prod_private.prod_traffic_allowed(f,true)) or (k in ('keyed','dockAck') and prod_private.prod_shipping_can(f,'room'))
 when 'Order Pulling' then case when k='ack' then r#>>'{work,recipient}'=a.username
   else supervisor or manager or checker or inspector or prod_private.prod_shipping_can(f,'room')
     or r#>>'{load,puller}'=a.username end
 when 'Checker Copy' then power or checker or inspector
 when 'Inspection' then power or inspector
 when 'Loading Crew' then supervisor or manager or (flags->>'docks_loading_crew'='Y'
   and prod_private.prod_dock_pipeline_trip_scope(a,f,r->>'trip','docks_loading_crew'))
 when 'Pick Confirm' then supervisor or manager or checker
 end;
 if allowed is not true then raise exception 'Shipping assignment required' using errcode='42501'; end if;
 if k in ('checker','inspector','puller') and not exists(
  select 1 from public.prod_gnc_00_core_users u where u.username=v and u.disabled_at is null and f=any(u.allowed_farms)
  and prod_private.prod_dock_pipeline_permissions(u,f)->>case k when 'puller' then 'docks_order_pulling' else 'docks_'||k||'_copy' end='Y'
 ) then raise exception 'Choose an eligible team member'; end if;
end $$;

create function prod_private.shipping218_guard(a public.prod_gnc_00_core_users,f text,r jsonb,k text,v text,n text)
returns void language plpgsql set search_path='' as $$
declare
 blocked boolean;
begin
 if k in ('verified','inspected','checked','approved','ready','arrived','checking','loading','loaded','confirmed')
  and coalesce(r#>>array['work',k],r#>>array['drop',k],r#>>array['load',k]) is not null then raise exception 'Stage already recorded'; end if;
 if k='checked' and r#>>'{drop,checking}' is null then raise exception 'Start checking first'; end if;
 if k in ('verified','inspected') and prod_private.shipping218_blocked(r) then raise exception 'Resolve the hold or issue first'; end if;
 if k='inspected' and not (r->>'verified')::boolean then raise exception 'Verify this order first'; end if;
 if k in ('checked','approved','loading','loaded','confirmed') then
  select bool_or(prod_private.shipping218_blocked(j) or not (j->>'verified')::boolean
   or (k<>'checked' and not (j->>'inspected')::boolean))
  into blocked from prod_private.shipping218_rows(f,r->>'trip') j where j->>'stop'=r->>'stop';
  if k='confirmed' and (r#>>'{drop,loaded}' is null or r#>>'{drop,freight}' is distinct from 'Y'
   or r#>>'{drop,charge}' is distinct from 'Y' or r#>>'{drop,printed}' is distinct from 'Y') then raise exception 'Finish loading and InSight checklist'; end if;
  if k='approved' and r#>>'{drop,checked}' is null then raise exception 'Complete checking first'; end if;
  if k='loaded' and r#>>'{drop,loading}' is null then raise exception 'Start loading first'; end if;
  if blocked or (k in ('loading','loaded','confirmed') and r#>>'{drop,approved}' is null) then
   if k not in ('loading','loaded') or length(trim(n))=0 or
    (a.username<>'dylan_collyge' and a.role not in ('super-admin','admin','administrator','qc-supervisor','manager'))
    then raise exception 'Incomplete drop. Supervisor override reason required for early loading'; end if;
  end if;
 end if;
 if k='missing' and nullif(r#>>'{work,missing}','') is not null and r#>>'{work,missing}'<>v then raise exception 'Find the pending missing tag first'; end if;
 if k='range' and (v!~'^[0-9]{1,10}-[0-9]{1,10}$' or split_part(v,'-',1)::bigint>split_part(v,'-',2)::bigint) then raise exception 'Enter start-end'; end if;
 if k='range' and exists(select 1 from prod_private.shipping218_state x where x.farm=f and x.line<>r->>'key' and x.data?'range'
  and int8range(split_part(x.data->>'range','-',1)::bigint,split_part(x.data->>'range','-',2)::bigint,'[]')
   && int8range(split_part(v,'-',1)::bigint,split_part(v,'-',2)::bigint,'[]')) then raise exception 'Tag range overlaps an assigned line'; end if;
 if k in ('scan','missing','returned') and r#>>'{work,range}' is not null and v::bigint not between
   split_part(r#>>'{work,range}','-',1)::bigint and split_part(r#>>'{work,range}','-',2)::bigint then raise exception 'Tag outside this range'; end if;
 if k in ('scan','missing','returned') and v!~'^[0-9]{1,10}$' then raise exception 'Enter a tag number'; end if;
 if k in ('racks','checkedQty','pickQty','early','final') and v!~'^[0-9]{1,8}$' then raise exception 'Enter a whole quantity'; end if;
 if k in ('keyed','help','backorder','removed','consult','freight','charge','printed') and v not in ('Y','N') then raise exception 'Invalid selection'; end if;
 if k='ack' and r#>>'{work,returned}' is null then raise exception 'No pending return'; end if;
 if k='dockAck' and r#>>'{load,dock}' is null then raise exception 'No pending dock'; end if;
 if k='dock' and v!~'^[1-9][0-9]{0,3}$' then raise exception 'Enter Dock number'; end if;
 if k='batch' and v not in ('Original Load','Add-On','Added Drop') then raise exception 'Unknown batch'; end if;
 if k='ptr' and ((v='In Review' and coalesce(r#>>'{load,ptr}','Pending Review')='Pending Review')
  or (v='Set Complete' and r#>>'{load,ptr}'='In Review' and nullif(r#>>'{load,set}','') is not null
  and nullif(r#>>'{load,initials}','') is not null)) is not true then raise exception 'Check PTR stage, Set and initials'; end if;
 if k='returned' and (r#>>'{work,returned}' is not null or not exists(select 1 from public.prod_gnc_00_core_users u
  where u.username=r->>'owner' and u.disabled_at is null and f=any(u.allowed_farms))) then raise exception 'Check evaluator assignment or pending return'; end if;
end $$;

create function prod_private.shipping218_progress(f text,r jsonb,k text,u text)
returns void language plpgsql set search_path='' as $$
begin
 insert into public.prod_ph_dock_item_status as p(farm_code,unique_id,checker_done,inspector_done,
 checker_completed_by,checker_done_at,inspector_completed_by,inspector_done_at,updated_at,updated_by)
 values(f,r->>'id',true,k='inspected',u,now(),case when k='inspected' then u end,case when k='inspected' then now() end,now(),u)
 on conflict(farm_code,unique_id) do update set checker_done=true,inspector_done=p.inspector_done or excluded.inspector_done,
 checker_completed_by=coalesce(p.checker_completed_by,u),checker_done_at=coalesce(p.checker_done_at,now()),
 inspector_completed_by=coalesce(p.inspector_completed_by,excluded.inspector_completed_by),
 inspector_done_at=coalesce(p.inspector_done_at,excluded.inspector_done_at),updated_by=u,updated_at=now();
end $$;

create function prod_private.shipping218_change(a public.prod_gnc_00_core_users,f text,t text,p jsonb)
returns bigint language plpgsql set search_path='' as $$
declare
 k text:=p->>'field'; v text:=trim(p->>'value'); n text:=coalesce(p->>'note','');
 stage_name text:=prod_private.shipping218_stage(k); r jsonb; s text:=''; l text:=''; prior jsonb; patch jsonb; receipt bigint;
begin
 if stage_name is null or v is null or length(v)>300 or length(n)>300 then raise exception 'Invalid shipping edit'; end if;
 if k='range' then perform pg_advisory_xact_lock(hashtextextended('shipping218 tags'||f,0)); end if;
 perform pg_advisory_xact_lock(hashtextextended('shipping218'||f||t,0));
 select j into strict r from prod_private.shipping218_rows(f,t) j where j->>'id'=p->>'id' and j->>'key'=p->>'key';
 perform prod_private.shipping218_authorize(a,f,r,k,v);
 perform prod_private.shipping218_guard(a,f,r,k,v,n);
 if k in ('verified','inspected','issue','help','checkedQty','pickQty','backorder','removed','consult','range','scan','missing','returned','ack') then
  l:=r->>'key'; s:=r->>'stop'; prior:=r->'work';
 elsif k in ('ready','arrived') or stage_name='PTR & Docks' then prior:=r->'load';
 else s:=r->>'stop'; prior:=r->'drop'; end if;
 if prior is distinct from p->'before' then raise exception 'Data changed. Refresh before saving'; end if;
 if k in ('verified','inspected') then perform prod_private.shipping218_progress(f,r,k,a.username); end if;
 if k in ('ready','arrived','checking','checked','approved','loading','loaded','confirmed','verified','inspected','ack','dockAck') then
  v:=clock_timestamp()::text;
 end if;
 patch:=jsonb_build_object(k,v);
 if k='dock' then
  if r->>'dock' is null and prod_private.prod_traffic_allowed(f,true) and not exists (
   select 1 from prod_private.shipping218_orders(f,t) x where x.detail->>'dock' is not null) then
    perform public.assign_dock_from_dock_setup_v1(f,t,v,null);
  end if;
  patch:=patch||jsonb_build_object('keyed','N','dockAck',null,'trafficDock',
   (select dock_number from public.ph_traffic_dock_checkins where farm_code=f and trip_number=t));
 end if;
 if k='batch' then patch:=patch||'{"ptr":"Pending Review","reviewAt":null,"finished":null,"set":null,"initials":null}'::jsonb; end if;
 if k='ptr' then patch:=patch||jsonb_build_object(case when v='In Review' then 'reviewAt' else 'finished' end,now()); end if;
 if k='returned' then patch:=patch||jsonb_build_object('recipient',r->>'owner','ack',null); end if;
 if k='ack' then patch:=patch||'{"returned":null,"recipient":null}'::jsonb; end if;
 if k='scan' and prior->>'missing'=v then patch:=patch||'{"missing":null}'::jsonb; end if;
 insert into prod_private.shipping218_alias values(f,r->>'id',r->>'key') on conflict do nothing;
 insert into prod_private.shipping218_state values(f,t,s,l,prior||patch)
 on conflict(farm,trip,stop,line) do update set data=excluded.data;
 insert into prod_private.shipping218_history(farm,trip,stop,line,actor,stage,field,old_value,new_value,note)
 values(f,t,s,l,a.username,stage_name,k,prior->>k,v,n) returning id into receipt;
 return receipt;
end $$;

create function public.prod_shipping218(p_farm text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare
 a public.prod_gnc_00_core_users:=prod_private.prod_active_actor(); f text:=p_farm; t text:=p_input->>'trip';
 rows_json jsonb; rev text; receipt bigint; wide boolean;
begin
 if a.id is null or (f=any(a.allowed_farms)) is not true or (a.allowed_warehouses is not null and (f=any(a.allowed_warehouses)) is not true)
 then raise exception 'Farm access required' using errcode='42501'; end if;
 wide:=coalesce(prod_private.prod_shipping_can(f,'shipping') or prod_private.prod_shipping_can(f,'room')
  or (f='10-PH' and prod_private.prod_ph_shipping_level(a) in ('VIEW_ONLY','FULL_EDIT') and a.role<>'order_puller')
  or prod_private.prod_traffic_allowed(f,true)
  or (a.department='161' and prod_private.prod_dock_pipeline_permissions(a,f) @> '{"docks_checker_copy":"Y"}')
  or a.role in ('super-admin','admin','administrator')
  or exists(select 1 from public.prod_user_access m where m.profile_id=a.auth_user_id and m.active and m.edit_any_row='Y'),false);
 if p_input?'field' then receipt:=prod_private.shipping218_change(a,f,t,p_input); end if;
 if p_input?'history' then
  if not wide and not exists(select 1 from public.prod_gnc_dock_trip_progress d where d.farm_code=f and d.tripnumber=t and a.username in (d.checker,d.inspector))
  and not exists(select 1 from prod_private.shipping218_state s where s.farm=f and s.trip=t and s.stop='' and a.username in (s.data->>'checker',s.data->>'inspector'))
  then raise exception 'History access denied' using errcode='42501'; end if;
  return jsonb_build_object('history',(select coalesce(jsonb_agg(to_jsonb(h)),'[]') from (
   select id,changed_at,actor,stage,field,old_value,new_value,note,stop,line from prod_private.shipping218_history
   where farm=f and trip=t and (stop='' or stop=p_input->>'history') and id<coalesce((p_input->>'cursor')::bigint,9223372036854775807)
   order by id desc limit 50) h));
 end if;
 select coalesce(jsonb_agg(j order by j->>'trip',j->>'id'),'[]') into rows_json from (
 select j from prod_private.shipping218_rows(f,null) j where wide or a.username in
 (j#>>'{team,checker}',j#>>'{team,inspector}',j#>>'{load,checker}',j#>>'{load,inspector}',j#>>'{load,puller}',j#>>'{work,recipient}')
 limit 1501) permitted;
 if jsonb_array_length(rows_json)>1500 then raise exception 'Shipping page capacity exceeded'; end if;
 rev:=md5(rows_json::text);
 return jsonb_build_object('farm',f,'actor',a.username,'revision',rev,'receipt',receipt,
 'rows',case when rev is distinct from p_input->>'revision' then rows_json end);
end $$;
revoke all on function public.prod_shipping218(text,jsonb) from public,anon;
grant execute on function public.prod_shipping218(text,jsonb) to authenticated,service_role;
revoke all on function prod_private.shipping218_orders(text,text),prod_private.shipping218_rows(text,text),
 prod_private.shipping218_stage(text),prod_private.shipping218_blocked(jsonb),
 prod_private.shipping218_guard(public.prod_gnc_00_core_users,text,jsonb,text,text,text),
 prod_private.shipping218_authorize(public.prod_gnc_00_core_users,text,jsonb,text,text),
 prod_private.shipping218_progress(text,jsonb,text,text),
 prod_private.shipping218_change(public.prod_gnc_00_core_users,text,text,jsonb)
 from public,anon,authenticated;
notify pgrst,'reload schema';
