begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- The live XLSX queue and assignment-backed Low Stock targets have separate prod owners.
-- Refuse retirement if a legacy run can still publish or an archived business set changed.
do $$
begin
    if exists(select from private.erp_sync_jobs where active)
        or exists(select from private.fast_erp_stage_runs_v1 where expires_at is null or expires_at>=now())
        or exists(select from private.erp_stage_publication_jobs_v3042 where last_attempt_at>now()-interval '14 days')
        or exists(select from private.ph_eval_item_low_stock_import_runs where created_at>now()-interval '14 days') then
        raise exception 'Live legacy stage present';
    end if;
    if (select count(*) from private.inventory_order_reconciliation_v23196)<>321379
        or (select count(*) from private.ph_eval_item_low_stock_order_rows)<>892784 then
        raise exception 'Backup cardinality changed';
    end if;
end $$;

drop function public.activate_eval_item_low_stock_import_v1(uuid) restrict;
drop function public.bulk_import_master_snapshot_v1(uuid,uuid,jsonb,text) restrict;
drop function public.fast_append_erp_stage_batch_v1(uuid,integer,jsonb) restrict;
drop function public.fast_commit_erp_stage_swap_v1(uuid) restrict;
drop function public.fast_commit_erp_stage_swap_v1(uuid,boolean) restrict;
drop function public.fast_ingest_drive_around_v1(jsonb,jsonb) restrict;
drop function public.fast_ingest_drive_around_v2374_base(jsonb,jsonb) restrict;
drop function public.fast_ingest_soc_orders_v1(jsonb,jsonb) restrict;
drop function public.finalize_eval_item_low_stock_file_v1(uuid,text,integer) restrict;
drop function private.fold_soc_average_orders_v23120(jsonb,jsonb) restrict;
drop function private.pause_erp_publication_v3077(uuid,text) restrict;
drop function private.prepare_drive_erp_part_v3042(uuid,text,integer,integer) restrict;
drop function private.prepare_erp_publication_part_v3064(uuid,integer,integer) restrict;
drop function private.prepare_erp_publication_v3077(uuid) restrict;
drop function public.prepare_eval_item_low_stock_file_v1(uuid,text,text,text,date,timestamp with time zone,text,text,bigint,text,integer,integer,jsonb,text,text,timestamp with time zone) restrict;
drop function private.reconcile_published_drive_membership_v3088() restrict;
drop function public.resume_erp_stage_publication_v3077(uuid) restrict;
drop function public.resume_failed_erp_sync_run_v3077(uuid,text) restrict;
drop function private.run_erp_stage_publication_v3042(uuid) restrict;
drop function private.schedule_erp_stage_publication_v3057(uuid) restrict;
drop function public.stage_eval_item_low_stock_rows_v1(uuid,jsonb) restrict;

drop table private.fast_erp_stage_rows_v1 restrict;
drop table private.inventory_order_reconciliation_v23196 restrict;
drop table private.ph_eval_item_low_stock_order_rows restrict;
notify pgrst,'reload schema';
commit;
