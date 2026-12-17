"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import type { Locale } from "@/lib/i18n";
import { ACCENTS, MODES, type ThemePrefs } from "@/lib/theme";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

/**
 * Språkvalet: på kontot (följer med till alla enheter) och i en cookie, så att servern
 * vet språket direkt vid varje sidvisning.
 */
export async function setLocale(locale: Locale) {
  const value = locale === "en" ? "en" : "sv";
  (await cookies()).set("locale", value, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  await saveOnProfile({ locale: value });
  revalidatePath("/", "layout");
  return {};
}

/** Utseendet (läge och färg) på kontot, så att det följer med till alla enheter. */
export async function setAppearance(prefs: ThemePrefs) {
  const mode = MODES.some((m) => m.key === prefs.mode) ? prefs.mode : null;
  const accent = ACCENTS.some((a) => a.key === prefs.accent) ? prefs.accent : null;
  if (!mode || !accent) return { error: "Okänt utseende" };
  await saveOnProfile({ theme_mode: mode, theme_accent: accent });
  return {};
}

async function saveOnProfile(patch: { locale?: string; theme_mode?: string; theme_accent?: string }) {
  if (!isSupabaseConfigured) return;
  const profile = await getCurrentProfile();
  if (!profile) return;
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update(patch).eq("id", profile.id);
  if (error) console.error("saveOnProfile:", error.message);
}
