-- Användare: kund/anställd, och radering som anonymiserar i stället för att ta bort data.

alter table public.profiles
  add column if not exists user_type text not null default 'anstalld' check (user_type in ('anstalld', 'kund')),
  add column if not exists anonymized_at timestamptz;

-- Tidigare följde profilen med när inloggningen togs bort (cascade) – och då försvann
-- all historik (tid, kommentarer, anteckningar). Profilraden ska finnas kvar, anonymiserad.
alter table public.profiles drop constraint if exists profiles_id_fkey;

-- RLS är redan på för profiles; ingen ny policy behövs – anonymiseringen sker på servern
-- med service-nyckeln efter att admin-rollen kontrollerats.
