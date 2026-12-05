-- Anteckningar: fria texter, privata eller delade, med eller utan projekt. Går att tagga personer i.
create table if not exists public.notes (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  body       text not null check (length(trim(body)) > 0),
  shared     boolean not null default false,        -- false = bara skribenten, true = alla (i projektet, eller alla om inget projekt)
  mentions   uuid[] not null default '{}',          -- personer som taggats med @
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_author_idx on public.notes (author_id, created_at desc);
create index if not exists notes_project_idx on public.notes (project_id, created_at desc);
alter table public.notes enable row level security;

-- Läsa: egna, taggade, eller delade (i projektet – eller för alla om anteckningen saknar projekt)
drop policy if exists "notes_read" on public.notes;
create policy "notes_read" on public.notes for select to authenticated using (
  author_id = auth.uid()
  or auth.uid() = any (mentions)
  or (shared and (project_id is null or public.can_manage_project(project_id)))
);
-- Skriva: bara skribenten, och bara i projekt man är med i
drop policy if exists "notes_insert" on public.notes;
create policy "notes_insert" on public.notes for insert to authenticated
  with check (author_id = auth.uid() and (project_id is null or public.can_manage_project(project_id)));
drop policy if exists "notes_update" on public.notes;
create policy "notes_update" on public.notes for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and (project_id is null or public.can_manage_project(project_id)));
drop policy if exists "notes_delete" on public.notes;
create policy "notes_delete" on public.notes for delete to authenticated using (author_id = auth.uid() or public.has_role('{admin}'));
grant select, insert, update, delete on public.notes to authenticated;

create or replace function public.notes_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before update on public.notes for each row execute function public.notes_touch();

-- Notiser kan peka på en anteckning
alter table public.notifications add column if not exists note_id uuid references public.notes(id) on delete cascade;

-- Notis till de som taggats (bara skribenten själv får skicka)
create or replace function public.notify_note_mentions(p_note uuid, p_users uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare
  n record;
  u uuid;
begin
  select id, body, project_id into n from public.notes where id = p_note and author_id = auth.uid();
  if n.id is null then
    raise exception 'Anteckningen finns inte';
  end if;
  foreach u in array p_users loop
    if u <> auth.uid() and public.wants_notification(u, 'mention') then
      insert into public.notifications (user_id, type, title, body, project_id, actor_id, note_id, dedupe_key)
      values (u, 'mention', 'Du nämndes i en anteckning', left(split_part(trim(n.body), E'\n', 1), 120), n.project_id, auth.uid(), n.id, 'note:' || n.id || ':' || u)
      on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
    end if;
  end loop;
end $$;
revoke execute on function public.notify_note_mentions(uuid, uuid[]) from public, anon;
grant execute on function public.notify_note_mentions(uuid, uuid[]) to authenticated;
