import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { runAs } from "@/lib/supabase/actAs";
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/config";
import type { McpContext } from "./access";

/**
 * Inloggad Supabase-klient för användaren bakom Claude-kopplingen. Skapas med en engångslänk (skickas aldrig som
 * mejl) som löses in direkt på servern, så att allt Claude gör går genom RLS precis som i appen. Sessionen
 * återanvänds tills strax innan den går ut.
 */
const sessions = new Map<string, { client: SupabaseClient; until: number }>();

async function userClient(ctx: McpContext): Promise<SupabaseClient> {
  const cached = sessions.get(ctx.userId);
  if (cached && cached.until > Date.now()) return cached.client;

  const { data: profile } = await ctx.db.from("profiles").select("email").eq("id", ctx.userId).maybeSingle();
  if (!profile?.email) throw new Error("Användaren saknar e-post");
  const { data: link, error } = await ctx.db.auth.admin.generateLink({ type: "magiclink", email: profile.email });
  if (error || !link?.properties?.hashed_token || link.user?.id !== ctx.userId) throw new Error("Kunde inte logga in användaren");

  const client = createClient(supabaseUrl, supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error: otpError } = await client.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
  if (otpError || !data.session || data.user?.id !== ctx.userId) throw new Error("Kunde inte logga in användaren");

  const expires = (data.session.expires_at ?? 0) * 1000;
  sessions.set(ctx.userId, { client, until: Math.min(expires - 5 * 60 * 1000, Date.now() + 50 * 60 * 1000) });
  return client;
}

/** Kör fn som användaren: appens server actions (createClient) använder då användarens egen inloggning. */
export async function asUser<T>(ctx: McpContext, fn: () => Promise<T>): Promise<T> {
  const client = await userClient(ctx);
  return runAs(client, fn);
}
