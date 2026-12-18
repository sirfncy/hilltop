"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/config";
import { safeNext } from "@/lib/mcp/oauth";
import { getT } from "@/lib/locale";
import { GOOGLE_SCOPES } from "@/lib/google";
import { rateLimited } from "@/lib/rateLimit";
import { actionIp } from "@/lib/appOrigin";

export async function signIn(_: unknown, formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  // Spärr mot gissning av lösenord: högst 10 försök per kvart per IP och per konto
  if (rateLimited(`login-ip:${await actionIp()}`, 10, 15 * 60_000) || rateLimited(`login-mail:${email}`, 10, 15 * 60_000)) {
    return { error: (await getT())("För många försök. Vänta en stund och prova igen.") };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: String(formData.get("password")),
  });
  if (error) return { error: (await getT())("Fel e-post eller lösenord.") };
  redirect(safeNext(formData.get("next")) ?? "/inbox");
}

/** Skickar vidare till Google. Tillbaka landar man i /auth/callback, som kollar inbjudan. */
export async function signInWithGoogle(_: unknown, formData?: FormData): Promise<{ error: string } | null> {
  const tr = await getT();
  const notEnabled = { error: tr("Google-inloggning är inte påslagen än. Logga in med e-post och lösenord så länge.") };
  if (!(await googleEnabled())) return notEnabled;
  const h = await headers();
  const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  // Claude-kopplingen: kom ihåg att vi ska tillbaka till godkännande-sidan efter Google
  const next = safeNext(formData?.get("next"));
  if (next) (await cookies()).set("login_next", next, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 600 });
  const supabase = await createClient();
  // Samma inloggning ger också kalender och mejl – en anställd kopplar aldrig Google separat.
  // access_type=offline ger en refresh-token (sparas i /auth/callback) så första inloggningen räcker.
  const scopes = GOOGLE_SCOPES.filter((s) => s.startsWith("https://")).join(" ");
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback`,
      scopes,
      queryParams: { prompt: "select_account", access_type: "offline", include_granted_scopes: "true" },
    },
  });
  if (error || !data.url) {
    console.error("signInWithGoogle:", error?.message);
    return notEnabled;
  }
  redirect(data.url);
}

/** Frågar Supabase om Google är påslaget, så man inte hamnar på en felsida. */
async function googleEnabled() {
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseAnonKey }, cache: "no-store" });
    const settings = (await res.json()) as { external?: { google?: boolean } };
    return Boolean(settings.external?.google);
  } catch {
    return false;
  }
}
