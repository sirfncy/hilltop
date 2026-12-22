@AGENTS.md

# Hilltop – instruktioner för Claude

Ägaren är UX-designer, inte utvecklare: förklara kort, på svenska, utan jargong.

- Stack: Next.js 16 (App Router, `cacheComponents` på), TypeScript, Tailwind v4, Supabase (`@supabase/ssr`).
- Läs `node_modules/next/dist/docs/` innan du använder Next-API:er – `middleware` heter `proxy` (`src/proxy.ts`).
- Dynamisk data (cookies, Supabase, `new Date()`) måste ligga under `<Suspense>` eller efter `await connection()`.
- Design: Linear-lik enkelhet, mycket luft. Bara typsnittet Bricolage Grotesque. Använd tokens i `src/app/globals.css`
  (neutraler överallt, `primary` för CTA/aktivt, `leaf-*` för tasks). Inga hårdkodade färger.
- UI-text på svenska.
- Databasändringar: ny fil i `supabase/migrations/`, alltid med RLS-policies. Roller: admin, projektledare, medarbetare, ekonomi.
- Tidszoner: teamet finns i Sverige (Europe/Stockholm) och Pakistan (Asia/Karachi). Exakta tidpunkter (möten,
  kommentarer) sparas som UTC (`timestamptz`) och visas i användarens tidszon. Rena kalenderdagar (tidrapportering,
  frånvaro, allokering) sparas som `date` (YYYY-MM-DD) utifrån användarens lokala datum, så de aldrig glider en dag.
  Använd `src/lib/timezone.ts` (`todayInTz`, `todayDateInTz`, `formatInTz`, `clockInTz`, `zonedToUtc`, `dayRangeUtc`),
  `getTimeZone()` på servern och `useTimeZone()` i klientkomponenter. Aldrig `new Date()` som "idag", aldrig
  hårdkodad `Europe/Stockholm`. I SQL: `public.user_today()` i stället för `current_date`.
- Hämta i webbläsaren med `read("…")` (`src/lib/read.ts`), aldrig med en serveråtgärd: Next kör serveråtgärder en i taget.
  Spara med `safeAction(…)`. Kundsidans delar delar på två frågor (`src/lib/data/projectRow.ts`) – lägg till fält där
  i stället för en egen fråga.
  Rader och kort som öppnar ett ärende får `{...taskAhead.hover(id)}` (`src/lib/ahead.ts`), så är det hämtat vid klicket.
- Utan env-variabler körs appen i demoläge (`isSupabaseConfigured`) – behåll det.
- Verifiera med `npm run build` och en skärmdump innan du säger att något är klart.
