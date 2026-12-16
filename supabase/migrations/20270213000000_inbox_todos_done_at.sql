-- När en snabbuppgift bockades av. Klara snabbuppgifter rensas bort vid midnatt (i användarens tidszon),
-- och då behöver vi veta vilken dag de blev klara. Befintliga klara räknas som klara när de skapades.
alter table public.inbox_todos add column if not exists done_at timestamptz;
update public.inbox_todos set done_at = created_at where done and done_at is null;
-- RLS: oförändrad – "inbox_todos_own" gäller hela raden (bara din egen lista).
