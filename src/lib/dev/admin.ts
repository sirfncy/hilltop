import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabaseUrl } from "@/lib/supabase/config";

/**
 * Kontoväxlaren finns BARA när appen körs lokalt (npm run dev) och den hemliga
 * nyckeln SUPABASE_SECRET_KEY ligger i .env.local. I produktion är den avstängd.
 * Nyckeln har inget NEXT_PUBLIC_-prefix, så den skickas aldrig till webbläsaren.
 */
export const devSwitcherEnabled =
  process.env.NODE_ENV === "development" && isSupabaseConfigured && Boolean(process.env.SUPABASE_SECRET_KEY);

/** Supabase-klient med full behörighet. Använd endast i utvecklingsverktyg. */
export function createAdminClient() {
  if (!devSwitcherEnabled) throw new Error("Utvecklingsverktygen är avstängda");
  return createClient(supabaseUrl, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
