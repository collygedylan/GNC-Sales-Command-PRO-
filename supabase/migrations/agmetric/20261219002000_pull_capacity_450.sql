begin;
set local lock_timeout='1500ms';
set local statement_timeout='8s';
set local search_path=pg_catalog,public;
select prod_private.prod_order_pull_lock();

-- Planning is independent of the buggy rating, fuel calibration and SOC source unit conversion.
-- Existing physical tags, trip indices and manifests are immutable inputs to this migration.
do $planner$
declare
  target record;
  body text;
  definition text;
  old_body text;
begin
  for target in select * from (values
    ('prod_ph_shipping_load','71862849a9ad4d2d8de23cc7979a6fc5'),
    ('prod_ph_shuttle_load','275f6e465ef5915ba5830e928423c473'),
    ('prod_ph_shuttle_neighbors','567e140b0432cea83e85babc1d7ef2c0'),
    ('prod_ph_bind_shuttle','e3df7b9a931ca9910322522c095855d5'),
    ('prod_ph_shipping_top_off','ccb7670f06689e9425a9d6a960d383ef'),
    ('prod_ph_queue_corridors','f417c57e412631047857b413853da206'),
    ('prod_ph_dispatch_pull_batch','fb36a7a660f8650415830536585dfcf4'),
    ('prod_order_pull_deal','f1de495efa7b8d552c8c40f2384ca640')
  ) as edits(routine,digest)
  loop
    select prosrc,pg_get_functiondef(oid) into strict old_body,definition from pg_proc
      where pronamespace='prod_private'::regnamespace and proname=target.routine;
    if md5(old_body)<>target.digest then raise exception 'Planner drift %',target.routine; end if;
    body:=replace(old_body,'650','450');
    if target.routine='prod_ph_dispatch_pull_batch' then
      body:=replace(old_body,
        $old$(wdu>650 and not (cardinality(p_tags)=1 and exists(select from public.prod_gnc_10_ph_order_pull_tags
        where pull_tag_id=p_tags[1] and pull_qty=1)))$old$,
        $new$(wdu>450 and cardinality(p_tags)<>1)$new$);
      if body=old_body then raise exception 'Dispatch predicate changed'; end if;
      body:=replace(body,'650 WingDingUnits or less.','450 WDU or less, or one oversized tag.');
    elsif target.routine='prod_ph_queue_corridors' then
      body:=replace(body,'and queue_position is not null','and buggy_id is null and queue_position is not null');
    elsif target.routine='prod_order_pull_deal' then
      body:=replace(body,'if candidate.wingdingunits<=remaining then',
        'if candidate.wingdingunits<=remaining or candidate.pull_tag_id=anchor.pull_tag_id then');
      body:=replace(body,'exit when remaining=0','exit when remaining<=0');
    end if;
    if body=old_body or strpos(definition,old_body)=0 then raise exception 'No planner change'; end if;
    execute replace(definition,old_body,body);
  end loop;
end $planner$;

-- Replan the queue under the dispatch lock. Never dispatch, retire or move a crew during installation.
do $queue$
declare
  before_loads jsonb;
  after_loads jsonb;
begin
  select jsonb_object_agg(buggy_id,load_manifest) into before_loads
    from public.prod_gnc_10_ph_order_pull_buggies where status<>'unloaded';
  perform prod_private.prod_ph_queue_corridors();
  select jsonb_object_agg(buggy_id,load_manifest) into after_loads
    from public.prod_gnc_10_ph_order_pull_buggies where status<>'unloaded';
  if before_loads is distinct from after_loads then raise exception 'Assigned manifest changed'; end if;
  if exists(select 1 from public.prod_gnc_10_ph_order_pull_tags
      where warehouse='10-PH' and buggy_id is null and queue_position is not null
      group by queue_position having count(*)>1 and sum(wingdingunits)>450) then
    raise exception 'Overloaded queued manifest';
  end if;
end $queue$;
commit;
