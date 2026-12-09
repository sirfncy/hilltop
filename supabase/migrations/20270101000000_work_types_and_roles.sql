-- Arbetstyper (ersätter den manuella "debiterbar"-växeln per tidspost) och arbetsroll per anställd.
-- work_types: de typer arbete kan vara av, oberoende av projekt.
-- profiles.work_role: anställdas yrkesroll (Designer/Backend/Frontend/Projektledare) – styr vilken
--                      arbetstyp som är förvald när de registrerar tid.
create table if not exists public.work_types (
  id       uuid primary key default gen_random_uuid(),
  key      text not null unique,
  name     text not null,
  position int  not null default 0
);

insert into public.work_types (key, name, position) values
  ('projektledning', 'Projektledning', 1),
  ('backend',        'Backend',        2),
  ('frontend',       'Frontend',       3),
  ('design',         'Design',         4),
  ('internmote',     'Internmöte',     5),
  ('kundmote',       'Kundmöte',       6),
  ('mentorskap',     'Mentorskap',     7)
on conflict (key) do nothing;

alter table public.work_types enable row level security;
drop policy if exists "work_types select" on public.work_types;
create policy "work_types select" on public.work_types for select using (auth.uid() is not null);

alter table public.time_entries
  add column if not exists work_type_id uuid references public.work_types(id) on delete set null;

alter table public.profiles add column if not exists work_role text;
do $$ begin
  alter table public.profiles add constraint profiles_work_role_check check (work_role in ('designer', 'backend', 'frontend', 'projektledare'));
exception when duplicate_object then null; end $$;
