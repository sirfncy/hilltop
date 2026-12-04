-- =====================================================================
-- Reaktioner på kommentarer + sprintstängning som tar med oavslutat
-- till nästa planerade sprint.
-- =====================================================================

create table if not exists public.comment_reactions (
  comment_id uuid not null references public.task_comments(id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  emoji      text not null check (emoji in ('👍', '❤️', '🔥', '🎉')),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id, emoji)
);

alter table public.comment_reactions enable row level security;

drop policy if exists "reactions_read" on public.comment_reactions;
create policy "reactions_read" on public.comment_reactions for select to authenticated
  using (exists (select 1 from public.task_comments c where c.id = comment_id));

drop policy if exists "reactions_insert" on public.comment_reactions;
create policy "reactions_insert" on public.comment_reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.task_comments c where c.id = comment_id));

drop policy if exists "reactions_delete" on public.comment_reactions;
create policy "reactions_delete" on public.comment_reactions for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.comment_reactions to authenticated;

-- Stäng sprint: klart arkiveras med sprinten. Oavslutat följer med till den
-- planerade sprint som ligger först – finns ingen går det tillbaka till backloggen.
create or replace function public.close_sprint(p_sprint uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_project uuid;
  v_next uuid;
begin
  select project_id into v_project from public.sprints where id = p_sprint and status = 'active';
  if v_project is null then
    raise exception 'Sprinten finns inte eller är redan stängd';
  end if;
  if not public.can_manage_project(v_project) then
    raise exception 'Bara projektets medlemmar kan stänga en sprint';
  end if;

  select id into v_next from public.sprints
  where project_id = v_project and status = 'planned'
  order by starts_on, started_at
  limit 1;

  update public.sprints set status = 'closed', closed_at = now(), closed_by = auth.uid() where id = p_sprint;
  update public.tasks set sprint_id = v_next where sprint_id = p_sprint and status <> 'done';
  update public.tasks set sprint_id = p_sprint where project_id = v_project and sprint_id is null and status = 'done';
end $$;
