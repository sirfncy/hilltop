-- Bara admin får skapa kunder. Appen och Claude-kopplingen kontrollerade redan det, men databasen
-- släppte igenom all personal – nu gäller samma regel hela vägen.
alter policy "projects_insert" on public.projects with check ((select public.is_admin()));
