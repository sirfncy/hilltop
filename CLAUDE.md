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
- Utan env-variabler körs appen i demoläge (`isSupabaseConfigured`) – behåll det.
- Verifiera med `npm run build` och en skärmdump innan du säger att något är klart.
