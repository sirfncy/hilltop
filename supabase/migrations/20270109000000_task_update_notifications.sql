-- Notis när ett ärende du är tilldelad ändras (status, prioritet, deadline, titel eller
-- beskrivning) av någon annan än dig själv. Tilldelning i sig hanteras redan av
-- notify_assignment() – den här triggern hoppar över det fallet.

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('assigned', 'mention', 'comment', 'deadline', 'time_approval', 'absence_request', 'absence_decided', 'absence_cancelled', 'task_updated'));

create or replace function public.notify_task_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  changes text[] := '{}';
begin
  -- Tilldelning (ny eller ändrad assignee) notifieras redan av notify_assignment()
  if new.assignee_id is null or new.assignee_id is distinct from old.assignee_id then
    return new;
  end if;
  if new.assignee_id = auth.uid() then
    return new;
  end if;

  if new.status is distinct from old.status then
    changes := changes || ('status till ' || case new.status
      when 'inbox' then 'Inkorg' when 'todo' then 'Att göra' when 'in_progress' then 'Pågår' when 'done' then 'Klart'
      else new.status::text end);
  end if;
  if new.priority is distinct from old.priority then
    changes := changes || ('prioritet till ' || case new.priority
      when 'low' then 'låg' when 'medium' then 'normal' when 'high' then 'hög' when 'urgent' then 'kritisk'
      else new.priority end);
  end if;
  if new.due_date is distinct from old.due_date then
    changes := changes || ('deadline till ' || coalesce(to_char(new.due_date, 'DD Mon'), 'ingen'));
  end if;
  if new.title is distinct from old.title then
    changes := changes || 'titeln';
  end if;
  if new.description is distinct from old.description then
    changes := changes || 'beskrivningen';
  end if;

  if array_length(changes, 1) is null then
    return new;
  end if;

  perform public.push_notification(
    new.assignee_id, 'task_updated', 'Ärendet uppdaterades',
    'Ändrade ' || array_to_string(changes, ', '), new.id, new.project_id, null
  );
  return new;
end $$;

drop trigger if exists tasks_notify_update on public.tasks;
create trigger tasks_notify_update after update on public.tasks
  for each row execute function public.notify_task_update();

revoke execute on function public.notify_task_update() from public, anon, authenticated;
