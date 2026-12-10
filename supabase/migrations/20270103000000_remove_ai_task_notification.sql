-- Tar bort "ai_task"-notistypen (ärenden från Claude via mejl) – funktionen är borttagen.
delete from public.notifications where type = 'ai_task';

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('assigned', 'mention', 'comment', 'deadline', 'time_approval', 'absence_request', 'absence_decided', 'absence_cancelled'));
