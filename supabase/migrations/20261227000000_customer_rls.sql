-- =====================================================================
-- Kunder (user_type = 'kund') får bara se och göra det appen visar dem.
-- Tidigare stoppades de bara i appen; via API:t kunde en kund som var
-- projektmedlem ändra projektet, ta bort medlemmar och läsa all personaldata.
--
--  1. can_access_project = admin eller projektmedlem (gamla betydelsen,
--     används där kunder ska kunna läsa/arbeta: releaser, dokument, anteckningar).
--     can_manage_project = samma, men aldrig för kunder (ändra projektet,
--     medlemmar, sprintar, epics, bräden).
--  2. Läsregler: kunder ser bara personer, kunder, bräden, epics och sprintar
--     i sina egna projekt. Anställda ser allt som förut.
--  3. Supportärenden: inte för kunder.
--  4. Nya ärenden och epics: skaparen är alltid du själv.
--  5. @-omnämnanden: bara personer som kan se ärendet, högst 20 åt gången.
--  6. Teamets frånvaro syns inte för kunder.
-- =====================================================================

-- ---------- 1. Två nivåer av projektbehörighet ----------
create or replace function public.can_access_project(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('{admin}') or public.is_project_member(p)
$$;
revoke execute on function public.can_access_project(uuid) from public, anon;
grant  execute on function public.can_access_project(uuid) to authenticated;

create or replace function public.can_manage_project(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not public.is_customer() and (public.has_role('{admin}') or public.is_project_member(p))
$$;

-- Det kunder fortsatt ska nå i sina projekt
drop policy if exists "releases_read" on public.releases;
create policy "releases_read" on public.releases for select to authenticated using (public.can_access_project(project_id));
drop policy if exists "releases_write" on public.releases;
create policy "releases_write" on public.releases for all to authenticated
  using (public.can_access_project(project_id)) with check (public.can_access_project(project_id));

drop policy if exists "documents_all" on public.project_documents;
create policy "documents_all" on public.project_documents for all to authenticated
  using (public.can_access_project(project_id)) with check (public.can_access_project(project_id));

drop policy if exists "subprojects_read" on public.subprojects;
create policy "subprojects_read" on public.subprojects for select to authenticated
  using (public.can_access_project(project_id));

drop policy if exists "notes_read" on public.notes;
create policy "notes_read" on public.notes for select to authenticated using (
  author_id = auth.uid()
  or auth.uid() = any (mentions)
  or (shared and (project_id is null or public.can_access_project(project_id)))
);
drop policy if exists "notes_insert" on public.notes;
create policy "notes_insert" on public.notes for insert to authenticated
  with check (author_id = auth.uid() and (project_id is null or public.can_access_project(project_id)));
drop policy if exists "notes_update" on public.notes;
create policy "notes_update" on public.notes for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and (project_id is null or public.can_access_project(project_id)));

-- Bräden: kunder får läsa men inte ändra
drop policy if exists "boards_write" on public.boards;
create policy "boards_write" on public.boards for all to authenticated
  using (public.has_role('{admin}') or (project_id is not null and public.can_manage_project(project_id)))
  with check (public.has_role('{admin}') or (project_id is not null and public.can_manage_project(project_id)));

-- ---------- 2. Läsregler för kunder ----------
-- Delar jag projekt med den här personen? (security definer: undviker RLS-loopar)
create or replace function public.shares_project_with(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.project_members a
    join public.project_members b on b.project_id = a.project_id
    where a.user_id = auth.uid() and b.user_id = p_user
  )
$$;
revoke execute on function public.shares_project_with(uuid) from public, anon;
grant  execute on function public.shares_project_with(uuid) to authenticated;

drop policy if exists "profiles_read" on public.profiles;
create policy "profiles_read" on public.profiles for select to authenticated using (
  not public.is_customer() or id = auth.uid() or public.shares_project_with(id)
);

drop policy if exists "clients_read" on public.clients;
create policy "clients_read" on public.clients for select to authenticated using (
  not public.is_customer()
  or exists (select 1 from public.projects p where p.client_id = clients.id and public.is_project_member(p.id))
);

drop policy if exists "members_read" on public.project_members;
create policy "members_read" on public.project_members for select to authenticated using (
  not public.is_customer() or public.is_project_member(project_id)
);

drop policy if exists "boards_read" on public.boards;
create policy "boards_read" on public.boards for select to authenticated using (
  not public.is_customer() or (project_id is not null and public.is_project_member(project_id))
);

drop policy if exists "columns_read" on public.board_columns;
create policy "columns_read" on public.board_columns for select to authenticated using (
  not public.is_customer()
  or exists (select 1 from public.boards b where b.id = board_id and b.project_id is not null and public.is_project_member(b.project_id))
);

drop policy if exists "epics_read" on public.epics;
create policy "epics_read" on public.epics for select to authenticated using (
  not public.is_customer() or (project_id is not null and public.is_project_member(project_id))
);

drop policy if exists "sprints_read" on public.sprints;
create policy "sprints_read" on public.sprints for select to authenticated using (
  not public.is_customer() or public.is_project_member(project_id)
);

-- ---------- 3. Supportärenden ----------
drop policy if exists "tickets_read" on public.support_tickets;
create policy "tickets_read" on public.support_tickets for select to authenticated using (not public.is_customer());
drop policy if exists "tickets_insert" on public.support_tickets;
create policy "tickets_insert" on public.support_tickets for insert to authenticated with check (not public.is_customer());
drop policy if exists "tickets_update" on public.support_tickets;
create policy "tickets_update" on public.support_tickets for update to authenticated
  using (not public.is_customer()) with check (not public.is_customer());

-- ---------- 4. Skaparen är du själv ----------
drop policy if exists "tasks_insert" on public.tasks;
create policy "tasks_insert" on public.tasks for insert to authenticated with check (
  (created_by is null or created_by = auth.uid())
  and (
    not public.is_customer()
    or (project_id is not null and public.is_project_member(project_id))
  )
);

drop policy if exists "epics_insert" on public.epics;
create policy "epics_insert" on public.epics for insert to authenticated with check (
  created_by = auth.uid()
  and not public.is_customer()
  and (project_id is null or public.can_manage_project(project_id))
);

-- ---------- 5. @-omnämnanden ----------
create or replace function public.notify_mentions(p_task uuid, p_users uuid[], p_where text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  u uuid;
begin
  if coalesce(array_length(p_users, 1), 0) > 20 then
    raise exception 'För många mottagare';
  end if;
  if p_where is not null and p_where not in ('en kommentar', 'en beskrivning') then
    raise exception 'Ogiltig plats';
  end if;

  select id, title, project_id, assignee_id, created_by into t from public.tasks where id = p_task
    and (assignee_id = auth.uid() or created_by = auth.uid() or public.has_role('{admin}')
         or (project_id is not null and public.is_project_member(project_id)));
  if t.id is null then
    raise exception 'Ärendet finns inte';
  end if;

  foreach u in array p_users loop
    -- Bara personer som själva kan se ärendet
    continue when u = auth.uid();
    continue when not (
      u = t.assignee_id or u = t.created_by
      or exists (select 1 from public.profiles p where p.id = u and p.role = 'admin' and p.active)
      or (t.project_id is not null and exists (select 1 from public.project_members m where m.project_id = t.project_id and m.user_id = u))
      or (t.project_id is null and exists (select 1 from public.profiles p where p.id = u and p.user_type <> 'kund' and p.active))
    );
    delete from public.notifications
      where user_id = u and task_id = p_task and type = 'comment' and emailed_at is null
        and created_at > now() - interval '1 minute';
    perform public.push_notification(
      u, 'mention', 'Du nämndes i ' || coalesce(p_where, 'ett ärende'), t.title, t.id, t.project_id, null
    );
  end loop;
end $$;
revoke execute on function public.notify_mentions(uuid, uuid[], text) from public, anon;
grant execute on function public.notify_mentions(uuid, uuid[], text) to authenticated;

-- ---------- 6. Teamets frånvaro: inte för kunder ----------
create or replace function public.team_away(p_from date, p_to date)
returns table (user_id uuid, full_name text, avatar_url text, kind text, start_date date, end_date date)
language sql stable security definer set search_path = public as $$
  select a.user_id, coalesce(p.full_name, p.email), p.avatar_url, a.kind::text, a.start_date, a.end_date
  from public.absence_requests a
  join public.profiles p on p.id = a.user_id
  where not public.is_customer()
    and a.status = 'approved'
    and a.kind in ('semester', 'ledighet', 'foraldraledighet')
    and p.active
    and a.user_id <> auth.uid()
    and a.end_date >= p_from
    and a.start_date <= p_to
  order by a.start_date, 2
$$;
revoke execute on function public.team_away(date, date) from public, anon;
grant execute on function public.team_away(date, date) to authenticated;

-- ---------- 7. Bilder i avatars-bucketen: bara bilder, max 5 MB ----------
update storage.buckets
   set file_size_limit = 5 * 1024 * 1024,
       allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
 where id = 'avatars';
