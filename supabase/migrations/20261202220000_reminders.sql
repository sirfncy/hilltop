-- =====================================================================
-- Påminnelser och arbetstid
--  · user_settings: varje persons egna val (t.ex. när tidpåminnelsen går ut).
--  · app_settings: gemensamma inställningar som bara admin ändrar
--    (t.ex. hur många timmar som ska registreras per dag, standard 8).
--  · Tid registreras bara i kvartar.
-- =====================================================================

create table if not exists public.user_settings (
  user_id          uuid primary key references public.profiles(id) on delete cascade default auth.uid(),
  reminder_enabled boolean not null default true,
  reminder_time    time    not null default '16:30',
  updated_at       timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists "user_settings_own" on public.user_settings;
create policy "user_settings_own" on public.user_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.user_settings to authenticated;

-- En enda rad (id = 1) med inställningar för hela företaget
create table if not exists public.app_settings (
  id          int primary key default 1 check (id = 1),
  daily_hours numeric(4,2) not null default 8 check (daily_hours > 0 and daily_hours <= 24),
  updated_at  timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists "app_settings_read" on public.app_settings;
create policy "app_settings_read" on public.app_settings for select to authenticated using (true);

drop policy if exists "app_settings_admin" on public.app_settings;
create policy "app_settings_admin" on public.app_settings for update to authenticated
  using (public.has_role('{admin}')) with check (public.has_role('{admin}'));

grant select, update on public.app_settings to authenticated;

-- Tid i kvartar
do $$ begin
  alter table public.time_entries add constraint time_entries_quarter_hours check (hours * 4 = round(hours * 4));
exception when duplicate_object then null;
end $$;
