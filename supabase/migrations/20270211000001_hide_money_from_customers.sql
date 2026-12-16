-- Steg 2 av 2: timpris och budget går inte längre att läsa direkt ur projects/subprojects.
-- Förut kunde en kund som var med i ett projekt läsa projektets timpris och budget via API:t.
-- Personalen läser dem nu via project_money()/subproject_money() (20270211000000_money_functions.sql).
--
-- OBS: läsrätten ges nu kolumn för kolumn. En ny kolumn i projects eller subprojects måste
-- läggas till i grant-listan nedan (i en ny migration) för att gå att läsa.

revoke select on public.projects from authenticated, anon;
grant select (
  id, client_id, name, code, status, project_manager_id, start_date, end_date, jira_project_key,
  severa_project_guid, created_at, updated_at, billable, owner_id, work_mode, drive_folder_id,
  drive_folder_name, icon_url
) on public.projects to authenticated;

revoke select on public.subprojects from authenticated, anon;
grant select (id, project_id, name, active, created_by, created_at, deleted_at) on public.subprojects to authenticated;
