-- Tid per ärende räknar bara godkänd tid (förslag som väntar på godkännande räknas inte).
create or replace function public.task_time_totals(task_ids uuid[])
returns table (task_id uuid, hours numeric)
language sql stable security definer set search_path = public as $$
  select te.task_id, sum(te.hours)
  from public.time_entries te
  join public.tasks t on t.id = te.task_id
  where te.task_id = any(task_ids)
    and te.status = 'approved'
    and (
      t.assignee_id = auth.uid() or t.created_by = auth.uid()
      or (t.project_id is not null and public.is_project_member(t.project_id))
      or public.has_role('{admin}')
    )
  group by te.task_id
$$;
revoke execute on function public.task_time_totals(uuid[]) from public, anon;
grant execute on function public.task_time_totals(uuid[]) to authenticated;
