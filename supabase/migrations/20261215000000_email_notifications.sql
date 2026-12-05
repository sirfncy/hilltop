-- Mejl för notiser (Postmark) + notis vid ny kommentar.

-- Ny notistyp: kommentar
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('assigned', 'mention', 'comment', 'deadline', 'ai_task', 'time_approval', 'absence_request', 'absence_decided', 'absence_cancelled'));

-- När mejlet skickades (null = ej skickat än). Befintliga notiser räknas som skickade.
alter table public.notifications add column if not exists emailed_at timestamptz;
update public.notifications set emailed_at = now() where emailed_at is null;
create index if not exists notifications_unsent_idx on public.notifications (created_at) where emailed_at is null;

-- Inställning: mejl på/av, och per notistyp (saknas nyckeln = på)
alter table public.user_settings add column if not exists email_enabled boolean not null default true;
alter table public.user_settings add column if not exists email_notify jsonb not null default '{}'::jsonb;

-- Notis när någon kommenterar: till den som har ärendet, den som skapade det och tidigare kommentatorer.
create or replace function public.notify_comment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t record;
  u uuid;
begin
  select id, title, project_id, assignee_id, created_by into t from public.tasks where id = new.task_id;
  if t.id is null then return new; end if;
  for u in
    select distinct x from (
      select t.assignee_id as x
      union all select t.created_by
      union all select author_id from public.task_comments where task_id = new.task_id
    ) s where x is not null and x is distinct from new.author_id
  loop
    insert into public.notifications (user_id, type, title, body, task_id, project_id, actor_id)
    select u, 'comment', 'Ny kommentar', t.title, t.id, t.project_id, new.author_id
    where public.wants_notification(u, 'comment');
  end loop;
  return new;
end $$;
drop trigger if exists task_comments_notify on public.task_comments;
create trigger task_comments_notify after insert on public.task_comments
  for each row execute function public.notify_comment();
revoke execute on function public.notify_comment() from public, anon, authenticated;

-- Den som @-nämns får bara omnämnandet, inte också "ny kommentar"
create or replace function public.notify_mentions(p_task uuid, p_users uuid[], p_where text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  u uuid;
begin
  select id, title, project_id into t from public.tasks where id = p_task
    and (assignee_id = auth.uid() or created_by = auth.uid() or public.has_role('{admin}')
         or (project_id is not null and public.is_project_member(project_id)));
  if t.id is null then
    raise exception 'Ärendet finns inte';
  end if;
  foreach u in array p_users loop
    if u <> auth.uid() then
      delete from public.notifications
        where user_id = u and task_id = p_task and type = 'comment' and emailed_at is null
          and created_at > now() - interval '1 minute';
      perform public.push_notification(
        u, 'mention', 'Du nämndes i ' || coalesce(p_where, 'ett ärende'), t.title, t.id, t.project_id, null
      );
    end if;
  end loop;
end $$;
revoke execute on function public.notify_mentions(uuid, uuid[], text) from public, anon;
grant execute on function public.notify_mentions(uuid, uuid[], text) to authenticated;
