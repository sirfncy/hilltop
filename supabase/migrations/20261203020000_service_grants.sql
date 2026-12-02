-- Servern (Claude-kopplingen, mejl/Slack-flödet, admins användarhantering) använder
-- service_role. Nya Supabase-projekt ger inte den rollen tabellrättigheter automatiskt.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.push_notification(uuid, text, text, text, uuid, uuid, text) to service_role;

-- Notis vid tilldelning: inte när du skapar/tilldelar dig själv (även när servern skapar åt dig)
create or replace function public.notify_assignment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and new.assignee_id is distinct from coalesce(auth.uid(), new.created_by) then
    perform public.push_notification(
      new.assignee_id, 'assigned', 'Nytt ärende till dig', new.title, new.id, new.project_id, null
    );
  end if;
  return new;
end $$;
revoke execute on function public.notify_assignment() from public, anon, authenticated;
