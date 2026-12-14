import type { createClient } from "@/lib/supabase/server";

/** När deadline-notiserna senast skapades för en användare (minne per serverinstans). */
const ensuredAt = new Map<string, number>();
const CHECK_MS = 10 * 60_000;

/**
 * Skapar dagens deadline-notiser (ärenden tilldelade dig med deadline idag) – högst var tionde minut
 * per användare. Notisen är ändå bara en per ärende och dag, så det behövs inte vid varje sidladdning.
 */
export async function ensureDeadlineNotifications(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  if (Date.now() - (ensuredAt.get(userId) ?? 0) < CHECK_MS) return;
  ensuredAt.set(userId, Date.now());
  await supabase.rpc("ensure_deadline_notifications");
}
