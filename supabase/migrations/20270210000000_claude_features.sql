-- =====================================================================
-- Claude-funktionerna slås av och på var för sig (sidan Funktioner)
--
-- claude_features: vilka funktioner admin har stängt av, t.ex.
-- {"estimate": false, "askHilltop": false}. En funktion som saknas är på.
-- Nycklarna är desamma som i koden (CLAUDE_TASKS i src/lib/ai/claude.ts):
-- daySummary, releaseNotes, invoiceSummary, estimate, supportTriage,
-- mailTask, askHilltop.
--
-- Ersätter den gemensamma claude_enabled (från 20270206000000_claude_texts):
-- var den avstängd blir alla funktioner avstängda, sedan tas den bort.
--
-- RLS: inga nya policyer. app_settings läses av alla inloggade
-- (app_settings_read) och ändras bara av admin (app_settings_admin).
-- =====================================================================

alter table public.app_settings add column if not exists claude_features jsonb not null default '{}'::jsonb;

do $$ begin
  alter table public.app_settings add constraint app_settings_claude_features_object check (jsonb_typeof(claude_features) = 'object');
exception when duplicate_object then null; end $$;

do $$ begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'app_settings' and column_name = 'claude_enabled') then
    execute $q$
      update public.app_settings
         set claude_features = '{"daySummary": false, "releaseNotes": false, "invoiceSummary": false, "estimate": false,
                                 "supportTriage": false, "mailTask": false, "askHilltop": false}'::jsonb
       where claude_enabled = false
    $q$;
    alter table public.app_settings drop column claude_enabled;
  end if;
end $$;
