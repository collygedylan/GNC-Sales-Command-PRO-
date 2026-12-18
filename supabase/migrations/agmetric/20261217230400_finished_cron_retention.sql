begin;
set local lock_timeout='5s';
set local statement_timeout='15s';

create function private.prune_finished_cron_31207() returns int
language plpgsql security invoker set search_path='' as $$
declare
    removed int;
begin
    if not pg_try_advisory_xact_lock(hashtextextended('agmetric-cron-retention',0)) then
        return 0;
    end if;
    with candidates as (
        select runid from cron.job_run_details
        where end_time<statement_timestamp()-interval '7 days'
            and status in ('succeeded','failed')
        order by runid limit 5000 for update skip locked
    )
    delete from cron.job_run_details d using candidates b
    where d.runid=b.runid and d.status in ('succeeded','failed')
        and d.end_time<statement_timestamp()-interval '7 days';
    get diagnostics removed=row_count;
    return removed;
end $$;
revoke all on function private.prune_finished_cron_31207() from public,anon,authenticated,service_role;
select cron.schedule('agmetric-finished-cron-7d','17 * * * *',
    $job$begin;
    set local lock_timeout='5s';
    set local statement_timeout='15s';
    select private.prune_finished_cron_31207();
    commit;$job$);
commit;
