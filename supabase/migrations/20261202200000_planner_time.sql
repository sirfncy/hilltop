-- =====================================================================
-- Veckoplan ↔ tidrapportering
--  · Google-händelser kan bockas av som klara (sparas per person).
--  · När något med tid bockas av skapas en tidrapport automatiskt.
--    source_key ("gcal:<id>" eller "task:<id>") gör att samma händelse
--    bara ger en rad, och att raden kan tas bort om bocken tas ur.
-- =====================================================================

create table if not exists public.calendar_event_done (
  user_id  uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  event_id text not null,          -- Googles id för händelsen
  done_at  timestamptz not null default now(),
  primary key (user_id, event_id)
);

alter table public.calendar_event_done enable row level security;

drop policy if exists "event_done_own" on public.calendar_event_done;
create policy "event_done_own" on public.calendar_event_done for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.calendar_event_done to authenticated;

alter table public.time_entries add column if not exists source_key text;

do $$ begin
  alter table public.time_entries add constraint time_entries_user_source_key unique (user_id, source_key);
exception when duplicate_object or duplicate_table then null;
end $$;

grant select, insert, update, delete on public.time_entries to authenticated;
