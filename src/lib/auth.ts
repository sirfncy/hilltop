import { cache } from "react";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getDemoPersona } from "@/lib/dev/demoPersona";
import type { Profile } from "@/lib/types";

/** Inloggad användares profil (med roll). I demoläge: den valda demorollen (se kontoväxlaren). */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  if (!isSupabaseConfigured) return getDemoPersona();
  const [supabase, auth] = await Promise.all([createClient(), getAuth()]);
  if (!auth.user) return null;
  // Tidszonen följer med här, så att getTimeZone() inte behöver fråga databasen en gång till.
  // Utseende och språk (de följer kontot, AccountPrefsSync) och dolda menyval också.
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, user_type, avatar_url, work_role, time_zone, theme_mode, theme_accent, locale, hidden_nav")
    .eq("id", auth.user.id)
    .maybeSingle();
  // Ett tillfälligt databasfel får inte göra en admin till medarbetare eller en kund till personal:
  // då visas felsidan i stället. Reservprofilen gäller bara när raden verkligen saknas.
  if (error) throw new Error(`getCurrentProfile: ${error.message}`);
  return (data as Profile) ?? { id: auth.user.id, full_name: null, email: auth.user.email ?? null, role: "medarbetare" };
});
