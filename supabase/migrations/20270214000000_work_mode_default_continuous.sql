-- Nya kunder får arbetssättet Löpande som standard (Sprintar väljs i inställningarna).
-- RLS: oförändrad – bara standardvärdet på kolumnen ändras.
alter table public.projects alter column work_mode set default 'continuous';
