-- Svarstid: tiden gäller tills ärendet påbörjas (Pågår), inte tills det är löst.
-- Påminnelsen om försenat ärende går därför bara för ärenden som ingen har börjat på.
create or replace function public.support_sla_sweep()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select id, assignee_id, project_id from public.tasks
     where is_support and status not in ('in_progress', 'done') and started_at is null
       and sla_due_at < now() and assignee_id is not null
  loop
    perform public.push_notification(r.assignee_id, 'support_sla', 'Supportärende över tid', public.support_label(r.id), r.id, r.project_id, 'support_sla:' || r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.support_sla_sweep() from public, anon, authenticated;
grant execute on function public.support_sla_sweep() to service_role;
