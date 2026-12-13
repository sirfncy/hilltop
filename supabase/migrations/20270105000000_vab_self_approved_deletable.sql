-- Sjuk och VAB är självgodkända (ingen admin har beslutat om dem) och ska därför gå att ta
-- bort precis som en väntande ansökan – till skillnad från frånvaro en admin har godkänt.
drop policy if exists "absence_delete" on public.absence_requests;
create policy "absence_delete" on public.absence_requests for delete to authenticated
  using (
    (user_id = auth.uid() or public.has_role('{admin}'))
    and (
      status = 'pending'
      or (status = 'approved' and kind in ('sjuk', 'vab') and end_date >= public.user_today())
    )
  );
