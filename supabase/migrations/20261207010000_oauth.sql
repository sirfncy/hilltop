-- Inloggning med OAuth för Claude-kopplingen (MCP).
-- En Claude-ägare lägger till connectorn en gång; varje person loggar in själv och
-- får en egen nyckel i api_tokens. Tabellerna nedan nås bara av servern (service-nyckeln):
-- RLS är på utan policies, så ingen inloggad användare kan läsa dem direkt.

-- Appar som registrerat sig (Claude gör det automatiskt)
create table if not exists public.oauth_clients (
  client_id     text primary key,
  client_name   text not null,
  redirect_uris text[] not null,
  created_at    timestamptz not null default now()
);
alter table public.oauth_clients enable row level security;

-- Engångskoder som byts mot en nyckel. Bara hashen sparas, och koden lever i 10 minuter.
create table if not exists public.oauth_codes (
  code_hash      text primary key,
  user_id        uuid not null references public.profiles(id) on delete cascade,
  client_id      text not null references public.oauth_clients(client_id) on delete cascade,
  redirect_uri   text not null,
  code_challenge text not null,
  expires_at     timestamptz not null,
  created_at     timestamptz not null default now()
);
alter table public.oauth_codes enable row level security;

-- Servern använder service_role (nya tabeller får inte rättigheten automatiskt)
grant select, insert, update, delete on public.oauth_clients, public.oauth_codes to service_role;
