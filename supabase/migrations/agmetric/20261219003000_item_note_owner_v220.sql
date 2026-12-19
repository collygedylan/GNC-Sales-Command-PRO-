begin;
set local lock_timeout='1s';
set local statement_timeout='5s';
create function public.prod_save_item_role_note_v220(p_farm text, p_unique_id text, p_role text, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
    actor public.prod_gnc_00_core_users := prod_private.prod_active_actor();
    author text;
begin
    perform public.prod_item_role_notes_v1(p_farm,p_unique_id,null,null);
    if p_role is null then raise invalid_parameter_value; end if;
    perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_farm,p_unique_id,p_role)::text,220));
    select updated_by into author from public.prod_item_role_notes
      where farm=p_farm and unique_id=p_unique_id and role=p_role for update;
    if found and author is distinct from actor.username and actor.role not in ('admin','super-admin') then
        raise insufficient_privilege using message='Only the author or an administrator can change this note.';
    end if;
    return public.prod_item_role_notes_v1(p_farm,p_unique_id,p_role,p_note);
end;
$$;
revoke all on function public.prod_save_item_role_note_v220(text,text,text,text) from public, anon;
grant execute on function public.prod_save_item_role_note_v220(text,text,text,text) to authenticated;
commit;
