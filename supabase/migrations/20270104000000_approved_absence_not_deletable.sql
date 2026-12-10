-- Godkänd frånvaro är beslutad och ska inte gå att ta bort – inte ens för admin.
-- (Tidigare kunde admin ta bort vad som helst; nu gäller samma regel för alla: bara väntande.)
drop policy if exists "absence_delete" on public.absence_requests;
create policy "absence_delete" on public.absence_requests for delete to authenticated
  using (status = 'pending' and (user_id = auth.uid() or public.has_role('{admin}')));
