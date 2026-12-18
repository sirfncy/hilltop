-- Inloggning i skrivbordsappen: engångsnyckeln sparas här i några minuter i stället för att skickas i
-- en webbadress (där den hamnade i webbläsarens historik). Appen hämtar den med sin egen kod.
-- Bara servern (service_role) kommer åt tabellen: RLS är på och inga regler finns.
create table if not exists public.desktop_logins (
  state_hash text primary key,
  token_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.desktop_logins enable row level security;
revoke all on public.desktop_logins from anon, authenticated;
grant select, insert, update, delete on public.desktop_logins to service_role;
