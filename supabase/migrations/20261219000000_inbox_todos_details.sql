-- Snabbuppgifter får beskrivning och estimat, så de följer med när de planeras till ett projekt.
-- RLS ändras inte: tabellens befintliga policy (bara ägaren) gäller även nya kolumner.
alter table public.inbox_todos add column if not exists description text;
alter table public.inbox_todos add column if not exists estimate_hours numeric check (estimate_hours is null or estimate_hours >= 0);
