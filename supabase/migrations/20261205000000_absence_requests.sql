-- =====================================================================
-- Ledighet och VAB: ansökningar som görs från Tidrapportering.
--  · Du ansöker för dig själv. Ansökan väntar tills admin/ekonomi beslutar.
--  · hours_per_day = null betyder hela dagar (enligt företagets arbetstid).
--  · Du kan ta tillbaka en ansökan så länge den inte är beslutad.
-- =====================================================================

create table if not exists public.absence_requests (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  kind          text not null check (kind in ('semester', 'ledighet', 'vab')),
  start_date    date not null,
  end_date      date not null,
  hours_per_day numeric(4,2) check (hours_per_day is null or (hours_per_day > 0 and hours_per_day <= 24)),
  note          text,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by    uuid references public.profiles(id) on delete set null,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists absence_requests_user_idx on public.absence_requests (user_id, start_date);
create index if not exists absence_requests_status_idx on public.absence_requests (status);

alter table public.absence_requests enable row level security;

-- Se: dina egna, eller alla om du är admin/ekonomi (de beslutar)
drop policy if exists "absence_read" on public.absence_requests;
create policy "absence_read" on public.absence_requests for select to authenticated
  using (user_id = auth.uid() or public.has_role('{admin,ekonomi}'));

-- Ansöka: bara för dig själv, och bara som väntande
drop policy if exists "absence_insert" on public.absence_requests;
create policy "absence_insert" on public.absence_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending' and decided_by is null);

-- Besluta: admin/ekonomi
drop policy if exists "absence_decide" on public.absence_requests;
create policy "absence_decide" on public.absence_requests for update to authenticated
  using (public.has_role('{admin,ekonomi}')) with check (public.has_role('{admin,ekonomi}'));

-- Ta tillbaka: din egen så länge den väntar (admin får alltid ta bort)
drop policy if exists "absence_delete" on public.absence_requests;
create policy "absence_delete" on public.absence_requests for delete to authenticated
  using ((user_id = auth.uid() and status = 'pending') or public.has_role('{admin}'));

grant select, insert, update, delete on public.absence_requests to authenticated;
