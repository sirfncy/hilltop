-- Servern (Claude-kopplingen, Fortnox, supportsorteringen, mejlutskick) använder service_role.
-- Tabeller som skapats efter den första rättighetsrundan (20261203020000) hade inga rättigheter för rollen,
-- så t.ex. Fortnox-kopplingen och supportsorteringen kunde inte spara något. RLS påverkas inte:
-- service_role används bara på servern och har redan samma rätt på alla äldre tabeller.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Och framöver: nya tabeller får rättigheten direkt, så att det här inte händer igen
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
