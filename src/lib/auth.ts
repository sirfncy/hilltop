import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getDemoPersona } from "@/lib/dev/demoPersona";
import type { Profile } from "@/lib/types";

/** Inloggad användares profil (med roll). I demoläge: den valda demorollen (se kontoväxlaren). */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  if (!isSupabaseConfigured) return getDemoPersona();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, user_type, avatar_url, work_role")
    .eq("id", auth.user.id)
    .single();
  return (data as Profile) ?? { id: auth.user.id, full_name: null, email: auth.user.email ?? null, role: "medarbetare" };
});
