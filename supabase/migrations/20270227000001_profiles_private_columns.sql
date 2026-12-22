-- Födelsedag, semesterdagar och arbetstid läses via my_birthday(), team_birthdays() och my_vacation() – inte direkt
-- ur profilerna, där även kunder kan läsa raderna för dem de delar projekt med.
-- OBS: en ny kolumn i profiles kräver "grant select (kolumn) on public.profiles to authenticated".
revoke select on public.profiles from authenticated;
grant select (id, email, full_name, avatar_url, role, jira_account_id, severa_user_guid, active, created_at, updated_at,
  company, user_type, anonymized_at, time_zone, work_role, hidden_nav, theme_mode, theme_accent, locale)
  on public.profiles to authenticated;
