"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/config";

export async function signIn(_: unknown, formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email")),
    password: String(formData.get("password")),
  });
  if (error) return { error: "Fel e-post eller lösenord." };
  redirect("/veckoplan");
}

/** Skickar vidare till Google. Tillbaka landar man i /auth/callback, som kollar inbjudan. */
export async function signInWithGoogle(_: unknown): Promise<{ error: string } | null> {
  const notEnabled = { error: "Google-inloggning är inte påslagen än. Logga in med e-post och lösenord så länge." };
  if (!(await googleEnabled())) return notEnabled;
  const h = await headers();
  const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback`, queryParams: { prompt: "select_account" } },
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
