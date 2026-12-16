"use server";

import { getT } from "@/lib/locale";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { claudeEnabled } from "@/lib/ai/claude";
import { answerQuestion, type AskTurn } from "@/lib/askHilltop";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";

/** Demoläge: ett svar i samma stil som Claudes, med länkar till demoärendena. */
const DEMO_ANSWER = `Erik Lund har tre öppna ärenden i Kund AB den här sprinten:
- [WEB-2 Formulär för offertförfrågan](/projekt/webb?arende=webb-2) – att göra, 6 h
- [WEB-4 Responsiv navigation](/projekt/webb?arende=webb-4) – pågår, 6,5 av 10 h
- [WEB-5 Film: uppdateringar](/projekt/webb?arende=webb-5) – i granskning

Inget av dem är försenat.`;

/**
 * Svarar på en fråga om Hilltop. Frågorna mot databasen körs med din egen inloggning (RLS), så svaret
 * bygger bara på sådant du själv får se. Kunder har inte funktionen.
 */
export async function askHilltop(question: string, history: AskTurn[] = []): Promise<{ answer?: string; error?: string }> {
  const tr = await getT();
  const q = question.trim();
  if (!q) return { error: tr("Skriv en fråga.") };
  if (q.length > 1000) return { error: tr("Frågan är för lång.") };
  if (!(await claudeEnabled())) return { error: tr("Claude är avstängt för teamet (Inställningar → Integrationer).") };
  if (!isSupabaseConfigured) return { answer: DEMO_ANSWER };

  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const supabase = await createClient();
  const { data: me } = await supabase.from("profiles").select("user_type").eq("id", auth.user.id).maybeSingle();
  if (me?.user_type === "kund") return { error: tr("Inte tillgängligt.") };

  const turns = (Array.isArray(history) ? history : [])
    .filter((h) => h && typeof h.q === "string" && typeof h.a === "string")
    .slice(-4);
  const today = todayInTz(await getTimeZone());
  const answer = await answerQuestion(supabase, auth.user.id, today, q, turns).catch(() => null);
  return answer ? { answer } : { error: tr("Claude kunde inte svara just nu. Försök igen.") };
}
