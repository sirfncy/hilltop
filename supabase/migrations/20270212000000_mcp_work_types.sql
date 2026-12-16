-- Claude-kopplingen (service-nyckeln) behöver läsa arbetstyperna för att kunna rapportera tid
-- med typ (t.ex. "2 h design på HMH"). Vanliga användare läser dem redan via "work_types select".
grant select on public.work_types to service_role;
