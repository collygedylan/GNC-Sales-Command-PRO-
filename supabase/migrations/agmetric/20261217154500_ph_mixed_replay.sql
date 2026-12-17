begin;
set local lock_timeout='5s';
set local statement_timeout='15s';
do $$
declare
    source text:=pg_get_functiondef('prod_private.prod_ph_publish(text,jsonb,jsonb)'::regprocedure);
    anchor text:='and deduplicated_against is null and file_date>stamp) then raise exception';
    guarded text:=$condition$and deduplicated_against is null and file_date>stamp)
            and not (
                route in ('PH_SOC_RESERVES','PH_SOC_OPEN')
                and f<>case when route='PH_SOC_RESERVES' then 'SOC_RESERVES' else 'SOC_OPEN_ORDERS' end
                and exists(select from pg_temp.ph_incoming where family<>f)
                and exists(
                    select from public.prod_ph_history_ingest_files prior
                    where prior.report_type=f and prior.logical_date=(stamp at time zone 'America/Chicago')::date
                        and prior.deduplicated_against is null and prior.file_date<=stamp
                        and prior.content_hash=(
                            select encode(sha256(convert_to('['||string_agg('"'||hash||'"',',' order by hash)||']','UTF8')),'hex')
                            from pg_temp.ph_incoming where family=f
                        )
                )
            ) then raise exception$condition$;
begin
    if position(anchor in source)=0 then raise exception 'Unexpected PH clock guard'; end if;
    execute replace(source,anchor,guarded);
end $$;
commit;
