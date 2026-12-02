-- =====================================================================
-- Kommentarer på tasks, med bifogade filer.
-- Filerna ligger i Supabase Storage (privat bucket "attachments") under
-- sökvägen <task-id>/<slumpat-id>/<filnamn>.
-- Rättigheter: den som får se en task får se och skriva kommentarer på den.
-- =====================================================================

create table if not exists public.task_comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  author_id  uuid references public.profiles(id) on delete set null default auth.uid(),
  body       text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists task_comments_task_idx on public.task_comments (task_id, created_at);

create table if not exists public.comment_attachments (
  id         uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.task_comments(id) on delete cascade,
  path       text not null unique,      -- sökväg i bucketen
  name       text not null,             -- originalnamn
  size       bigint,
  mime_type  text,
  created_at timestamptz not null default now()
);
create index if not exists comment_attachments_comment_idx on public.comment_attachments (comment_id);

-- Kan inloggad användare se tasken? (återanvänder tasks-reglerna)
create or replace function public.can_read_task(t uuid)
returns boolean language sql stable security invoker set search_path = public as $$
  select exists (select 1 from public.tasks where id = t)
$$;

-- ---------- RLS ----------
alter table public.task_comments       enable row level security;
alter table public.comment_attachments enable row level security;

drop policy if exists "comments_read" on public.task_comments;
create policy "comments_read" on public.task_comments for select to authenticated
  using (public.can_read_task(task_id));

drop policy if exists "comments_insert" on public.task_comments;
create policy "comments_insert" on public.task_comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_read_task(task_id));

drop policy if exists "comments_delete" on public.task_comments;
create policy "comments_delete" on public.task_comments for delete to authenticated
  using (author_id = auth.uid() or public.has_role('{admin}'));

drop policy if exists "attachments_read" on public.comment_attachments;
create policy "attachments_read" on public.comment_attachments for select to authenticated
  using (exists (select 1 from public.task_comments c where c.id = comment_id));

drop policy if exists "attachments_insert" on public.comment_attachments;
create policy "attachments_insert" on public.comment_attachments for insert to authenticated
  with check (exists (select 1 from public.task_comments c where c.id = comment_id and c.author_id = auth.uid()));

grant select, insert, delete on public.task_comments, public.comment_attachments to authenticated;

-- ---------- Fillagring ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 26214400)  -- max 25 MB per fil
on conflict (id) do nothing;

-- Ladda upp/läsa filer i mappen för en task man får se
drop policy if exists "attachments_upload" on storage.objects;
create policy "attachments_upload" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and public.can_read_task(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "attachments_download" on storage.objects;
create policy "attachments_download" on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments'
    and public.can_read_task(((storage.foldername(name))[1])::uuid)
  );
