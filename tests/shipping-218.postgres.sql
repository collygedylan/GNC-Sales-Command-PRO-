-- Signed, rolled-back acceptance check for the v3.1.217 Park Hill order cohort.
begin;
set local statement_timeout='20s';
set local lock_timeout='2s';
select set_config('request.jwt.claim.sub',auth_user_id::text,true)
from public.prod_gnc_00_core_users where username='dylan_collyge';
do $$
declare
 r jsonb; result jsonb; patch jsonb; command jsonb; field_name text; actor text;
begin
 if has_function_privilege('anon','public.prod_shipping218(text,jsonb)','execute')
 or has_table_privilege('authenticated','prod_private.shipping218_history','insert,update,delete')
 then raise exception 'Shipping privilege violation'; end if;
 select j into strict r from prod_private.shipping218_rows('10-PH','T38784') j
 where j->>'stop'='10' and j->>'item'='002081.030.1';
 if r->>'verified' is distinct from 'true' or r->>'closed' is distinct from 'true' then raise exception 'ERP receipt missing'; end if;
 command:=jsonb_build_object('id',r->>'id','key',r->>'key','trip',r->>'trip');
 actor:=r->>'owner';
 for patch in select value from jsonb_array_elements('[
  ["load","initials","DC"],["load","set","1"],["load","ptr","In Review"],["load","ptr","Set Complete"],
  ["load","batch","Add-On"],["load","dock","53"],["load","keyed","Y"],["load","dockAck","Y"],
  ["work","range","701-710"],["work","missing","702"],["work","scan","702"],["work","inspected","Y"],
  ["work","help","Y"],["work","help","N"],["drop","checking","Y"],["drop","checked","Y"],
  ["drop","rackType","A"],["drop","shelves","3"],["drop","racks","4"],["drop","approved","Y"],
  ["drop","loading","Y"],["drop","loaded","Y"],["work","pickQty","167"],
  ["drop","freight","Y"],["drop","charge","Y"],["drop","printed","Y"],["drop","confirmed","Y"],
  ["work","returned","702"]
 ]'::jsonb) loop
  field_name:=patch->>1;
  result:=public.prod_shipping218('10-PH',command||jsonb_build_object('field',field_name,'value',patch->>2,'before',r->(patch->>0)));
  select j into strict r from jsonb_array_elements(result->'rows') j where j->>'id'=command->>'id';
  if field_name='help' and patch->>2='Y' then
   begin
    perform public.prod_shipping218('10-PH',command||jsonb_build_object('field','loading','value','Y','before',r->'drop'));
    raise exception 'Unverified load allowed';
   exception when raise_exception then
    if sqlerrm not like 'Incomplete drop%' then raise; end if;
   end;
  end if;
 end loop;
 if r#>>'{load,ptr}' is distinct from 'Pending Review' or r#>>'{work,missing}' is not null
 or r#>>'{drop,confirmed}' is null or r#>>'{work,recipient}' is distinct from actor then raise exception 'Workflow mismatch'; end if;
 if jsonb_array_length(public.prod_shipping218('10-PH',command||'{"history":"10"}') -> 'history')<28 then raise exception 'Missing changes'; end if;
 perform set_config('request.jwt.claim.sub',(select auth_user_id::text from public.prod_gnc_00_core_users where username=actor),true);
 perform public.prod_shipping218('10-PH',command||jsonb_build_object('field','ack','value','Y','before',r->'work'));
end $$;
rollback;
