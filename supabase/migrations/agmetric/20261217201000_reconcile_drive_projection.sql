begin;
set local lock_timeout='5s';
set local statement_timeout='180s';
set local search_path='';
set local timezone='UTC';

-- Bind recovery to the frozen publication, including when the same file was published twice.
create view private.drive_repair_scope_31203 with(security_invoker=true) as
select * from (values
    ('19vAFlebg5A4DTdsHcEJzlGOrIFpyxNpR','d69c0533-c7c4-45a4-88d7-7f85e768d9b0'::uuid,9782),
    ('1agN6By4Kel75bYuOiMtmLS38FH0xO7uc','9a85f601-7e6e-4d64-80fd-697e29908307'::uuid,9751),
    ('1CWxDxOanHbZsFR1tzZfqyahV2cyuzjpB','77211018-164e-42d8-9ec2-4c310b335ad6'::uuid,9698),
    ('1HWDuE_uvpiozULF_iqBuWziZ-dQP-vyM','0e1e7e17-a6c0-4f89-beda-091cf33aeff9'::uuid,9686),
    ('1iWdnj8MxEJ0Dn-lxPkFmzM0v2vC3J5j7','5674d3cd-f265-40bc-89ac-24f0fee4ee38'::uuid,9610),
    ('1tZKWqt7-1N0ce0DyrTdtmU-GwJTsPCGN','0c641f1a-3ba5-4116-8979-4e39f06c317a'::uuid,9701),
    ('1VPUm8wASGaZq-wTwKh8R1VRJYerXxmVi','675074b3-e9ff-4e9e-bfc0-36dcb4076eb6'::uuid,9695),
    ('1ZkZrMEeM34nMeFr00W9K21O7bZ0K_reF','599f56cd-9014-4471-b2fc-98a11dfe57ed'::uuid,9698)
) v(file_id,publication_id,source_rows);
revoke all on private.drive_repair_scope_31203 from public,anon,authenticated,service_role;

create view private.drive_repair_expected_31203 with(security_invoker=true) as
select md5(j.file_id||'|'||m.unique_id) history_key,'drive_around'::text source_kind,
    m.unique_id source_unique_id,j.file_id source_file_id,j.file_meta->>'file_name' source_file_name,
    (j.file_meta->>'report_date')::date report_date,m.itemcode,m.commonname,m.contsize,m.locationcode,m.lotcode,m.season,
    private.manager_report_safe_numeric_v1(m.ptravailable) ptravailable,
    private.manager_report_safe_numeric_v1(m.ptronhand) on_hand,
    private.manager_report_safe_numeric_v1(m.ptrreviewed) review,
    private.manager_report_safe_numeric_v1(m.ptravailable) available,
    private.manager_report_safe_numeric_v1(m.s_lts) open_stock,m.priority pri,
    private.manager_report_safe_numeric_v1(m.listprice) unit_list_price,coalesce(m.photos,'[]'::jsonb) photos,
    m.photo_url,m.photo_date::text photo_date,m.spec,m.caliper,m.loc_match_pct,m.loc_photo_match,
    m.pick_note,m.av_note,m.sales_note,m.holdstopcode hold_stop_code,m.holdstopreason hold_stop_reason,
    'drive_file_snapshot'::text archive_reason
from private.drive_repair_scope_31203 s join private.erp_drive_archive_jobs_v3048 j using(publication_id,file_id,source_rows)
join private.erp_drive_archive_batches_v3048 b using(publication_id) cross join lateral unnest(b.source_rows) m;
revoke all on private.drive_repair_expected_31203 from public,anon,authenticated,service_role;

-- Preserve the established check for unrelated jobs. Compare every projected source field for this recovery.
alter function private.drive_mode_projection_matches_source_v3039(text,date,integer)
    rename to drive_mode_projection_keys_v3039;
create function private.drive_mode_projection_matches_source_v3039(p_file text,p_date date,p_count integer)
returns boolean language plpgsql stable set search_path='' as $$
begin
    if not exists(select from private.drive_repair_scope_31203 where file_id=p_file) then
        return private.drive_mode_projection_keys_v3039(p_file,p_date,p_count);
    end if;
    return (
        with expected as materialized (
            select * from private.drive_repair_expected_31203 where source_file_id=p_file and report_date=p_date
        ), actual as materialized (
            select history_key,source_kind,source_unique_id,source_file_id,source_file_name,report_date,
                itemcode,commonname,contsize,locationcode,lotcode,season,ptravailable,on_hand,review,available,
                open_stock,pri,unit_list_price,photos,photo_url,photo_date,spec,caliper,loc_match_pct,loc_photo_match,
                pick_note,av_note,sales_note,hold_stop_code,hold_stop_reason,archive_reason
            from public.ph_drive_mode_history where source_file_id=p_file and source_kind='drive_around'
                and archive_reason='drive_file_snapshot'
        )
        select (select count(*) from actual)=p_count and (select count(distinct history_key) from expected)=p_count
            and not exists(table expected except all table actual)
            and not exists(table actual except all table expected)
    );
end $$;
revoke all on function private.drive_mode_projection_matches_source_v3039(text,date,integer) from public,anon,authenticated,service_role;

select pg_advisory_xact_lock(hashtext('agdata-erp-soc-history-v3046'));
lock table private.erp_drive_archive_jobs_v3048,private.erp_drive_archive_batches_v3048 in share row exclusive mode;
create temporary table recovered_projection on commit drop as table private.drive_repair_expected_31203;
alter table pg_temp.recovered_projection add primary key(history_key);

do $$
begin
    if (select count(*) from pg_temp.recovered_projection)<>77621 or
       (select count(*) from private.erp_drive_archive_jobs_v3048 where archived_at is null)<>8 or
       (select count(*) from private.drive_repair_scope_31203 join private.erp_drive_archive_jobs_v3048
          using(publication_id,file_id,source_rows) where archived_at is null)<>8 then
        raise exception 'Frozen publication set changed';
    end if;
    perform 1 from public.ph_drive_mode_history h join private.drive_repair_scope_31203 s on s.file_id=h.source_file_id
        where h.archive_reason='drive_file_snapshot' for update of h;
    if (select md5(string_agg(md5(to_jsonb(h)::text),'' order by history_key))
        from public.ph_drive_mode_history h where source_file_id='19vAFlebg5A4DTdsHcEJzlGOrIFpyxNpR') is distinct from
        'bd9fdeac839415494cf5a31b52b02d49' then
        raise exception 'Previous projection no longer matches recovery evidence';
    end if;
    if (select count(*) from public.ph_drive_mode_history h join pg_temp.recovered_projection r using(history_key)
        where h.source_file_id=r.source_file_id and h.source_unique_id=r.source_unique_id
            and h.archive_reason='drive_file_snapshot' and h.source_kind='drive_around')<>9759 then
        raise exception 'Shared identity set changed';
    end if;
    if not exists(select from private.erp_drive_archive_jobs_v3048 where publication_id='3ef5de06-b667-4233-9550-3456610221c8'
        and file_id='19vAFlebg5A4DTdsHcEJzlGOrIFpyxNpR' and archived_at is not null and source_rows=9772) then
        raise exception 'Missing prior publication';
    end if;
end $$;

-- Publication 3ef5de06 remains recoverable. Keep prior-only rows in place under their original history keys.
do $$
declare changed int;
begin
    update public.ph_drive_mode_history h set archive_reason='superseded_drive_file_snapshot',
        row_state_hash=md5(private.history_business_state_v3039(to_jsonb(h)||
            jsonb_build_object('archive_reason','superseded_drive_file_snapshot'))::text)
    where h.source_file_id='19vAFlebg5A4DTdsHcEJzlGOrIFpyxNpR' and h.source_kind='drive_around'
        and h.archive_reason='drive_file_snapshot'
        and not exists(select from pg_temp.recovered_projection r where r.history_key=h.history_key);
    get diagnostics changed=row_count;
    if changed<>13 then raise exception 'Prior membership changed'; end if;
end $$;

insert into public.ph_drive_mode_history as h(
    history_key,source_kind,source_unique_id,source_file_id,source_file_name,report_date,itemcode,commonname,
    contsize,locationcode,lotcode,season,ptravailable,on_hand,review,available,open_stock,pri,unit_list_price,
    photos,photo_url,photo_date,spec,caliper,loc_match_pct,loc_photo_match,pick_note,av_note,sales_note,
    hold_stop_code,hold_stop_reason,archive_reason
)
select * from pg_temp.recovered_projection
on conflict(history_key) do update set
    (source_file_name,report_date,itemcode,commonname,contsize,locationcode,lotcode,season,ptravailable,
     on_hand,review,available,open_stock,pri,unit_list_price,photos,photo_url,photo_date,spec,caliper,
     loc_match_pct,loc_photo_match,pick_note,av_note,sales_note,hold_stop_code,hold_stop_reason,updated_at)
    =(excluded.source_file_name,excluded.report_date,excluded.itemcode,excluded.commonname,excluded.contsize,
     excluded.locationcode,excluded.lotcode,excluded.season,excluded.ptravailable,excluded.on_hand,excluded.review,
     excluded.available,excluded.open_stock,excluded.pri,excluded.unit_list_price,excluded.photos,excluded.photo_url,
     excluded.photo_date,excluded.spec,excluded.caliper,excluded.loc_match_pct,excluded.loc_photo_match,
     excluded.pick_note,excluded.av_note,excluded.sales_note,excluded.hold_stop_code,excluded.hold_stop_reason,now())
where h.source_unique_id=excluded.source_unique_id and h.source_file_id=excluded.source_file_id
    and h.archive_reason=excluded.archive_reason and h.source_kind=excluded.source_kind;

update public.ph_drive_mode_history h
set row_state_hash=md5(private.history_business_state_v3039(to_jsonb(h))::text)
from pg_temp.recovered_projection r where h.history_key=r.history_key and h.source_file_id='19vAFlebg5A4DTdsHcEJzlGOrIFpyxNpR'
    and h.row_state_hash is distinct from md5(private.history_business_state_v3039(to_jsonb(h))::text);

do $$
declare j record;
begin
    for j in select s.*, (job.file_meta->>'report_date')::date d from private.drive_repair_scope_31203 s
        join private.erp_drive_archive_jobs_v3048 job using(publication_id)
    loop
        if private.drive_mode_projection_matches_source_v3039(j.file_id,j.d,j.source_rows) is not true then
            raise exception 'Full projection mismatch %',j.file_id;
        end if;
        insert into private.drive_mode_projection_receipts_v3039(file_id,report_date,row_count,published_at)
        values(j.file_id,j.d,j.source_rows,clock_timestamp())
        on conflict(file_id) do update set report_date=excluded.report_date,row_count=excluded.row_count,
            published_at=excluded.published_at;
        update private.erp_drive_archive_jobs_v3048 set archived_at=clock_timestamp(),last_sqlstate=null
        where publication_id=j.publication_id and archived_at is null;
        if not found then raise exception 'Publication race'; end if;
    end loop;
end $$;
commit;
