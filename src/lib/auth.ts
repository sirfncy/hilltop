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
  // Tidszonen följer med här, så att getTimeZone() inte behöver fråga databasen en gång till
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, user_type, avatar_url, work_role, time_zone")
    .eq("id", auth.user.id)
    .single();
  return (data as Profile) ?? { id: auth.user.id, full_name: null, email: auth.user.email ?? null, role: "medarbetare" };
});
