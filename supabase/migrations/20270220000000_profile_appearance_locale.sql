-- Utseende och språk följer kontot (inte webbläsaren): samma val på dator, telefon och Mac-appen.
-- null = inte valt än (då gäller det som finns i webbläsaren, eller standard).
alter table public.profiles
  add column if not exists theme_mode text check (theme_mode in ('light', 'dark', 'auto')),
  add column if not exists theme_accent text check (theme_accent in ('blue', 'green', 'yellow')),
  add column if not exists locale text check (locale in ('sv', 'en'));

-- RLS: befintliga profiles_read/profiles_update gäller (man uppdaterar sin egen rad, admin alla).
grant select (theme_mode, theme_accent, locale), update (theme_mode, theme_accent, locale) on public.profiles to authenticated;
grant select (theme_mode, theme_accent, locale), update (theme_mode, theme_accent, locale) on public.profiles to service_role;
