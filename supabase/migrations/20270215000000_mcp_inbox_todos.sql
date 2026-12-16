-- Claude-kopplingen (service_role) läser och ändrar snabbuppgifter. Koden filtrerar alltid på användarens id.
-- RLS: oförändrad – "inbox_todos_own" gäller inloggade användare; service_role går förbi RLS.
grant select, insert, update, delete on public.inbox_todos to service_role;
