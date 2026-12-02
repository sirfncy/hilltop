import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabaseUrl } from "./config";

/**
 * Supabase-klient med full behörighet (förbi RLS). BARA på servern, och bara där
 * ingen inloggad användare finns att gå via: Claude-kopplingen (MCP), mejl/Slack-
 * flödet och admins användarhantering. Kontrollera alltid behörighet själv innan.
 * Kräver SUPABASE_SECRET_KEY i .env.local (skickas aldrig till webbläsaren).
 */
export const serviceConfigured = isSupabaseConfigured && Boolean(process.env.SUPABASE_SECRET_KEY);

export function createServiceClient() {
  if (!serviceConfigured) throw new Error("SUPABASE_SECRET_KEY saknas");
  return createClient(supabaseUrl, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
