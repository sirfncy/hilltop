-- =====================================================================
-- Claude sorterar nya supportärenden
--
-- När en kund skickar ett supportärende sätter Claude prioritet, rätt
-- projekt (bara bland kundens egna) och ansvarig – utifrån yrkesroll,
-- veckans allokering och godkänd frånvaro. Claude skriver aldrig till kunden.
--
-- support_triage sparar Claudes korta motivering ("Erik är frontend och har
-- mest tid kvar den här veckan"). Den kan nämna kollegors frånvaro och
-- beläggning, så den ligger i en egen tabell som bara anställda läser –
-- kunden läser sina egna ärenden i tasks och får aldrig se den.
-- Raden skrivs av servern (efter att kundens ärende sparats); ingen
-- inloggad användare kan skriva eller ändra den.
-- =====================================================================

create table if not exists public.support_triage (
  task_id         uuid primary key references public.tasks(id) on delete cascade,
  note            text not null check (length(note) <= 400),
  priority_before text,
  assignee_before uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);

alter table public.support_triage enable row level security;

drop policy if exists "support_triage_read" on public.support_triage;
create policy "support_triage_read" on public.support_triage for select to authenticated
  using (not public.is_customer());

grant select on public.support_triage to authenticated;
