-- Claude-kopplingen (service_role) får läsa frånvaro, anteckningar och prospekt, skriva anteckningar och
-- uppdatera prospekt. Koden i src/lib/mcp gör samma behörighetskontroller som RLS-policyerna
-- (frånvaro: egen + kollegors godkända ledighet; anteckningar: notes_read; prospekt: bara teamet).
-- RLS: oförändrad – policyerna gäller inloggade användare; service_role går förbi RLS.
grant select on public.absence_requests to service_role;
grant select, insert on public.notes to service_role;
grant select, update on public.prospects to service_role;
grant select, insert on public.prospect_activities to service_role;
grant execute on function public.vacation_days_used_in(uuid, date, date) to service_role;
