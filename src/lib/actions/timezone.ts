"use server";

import { getT } from "@/lib/locale";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { isValidTimeZone } from "@/lib/timezone";

/** Sparar webbläsarens tidszon på din profil (och i en cookie för demoläget). */
export async function setTimeZone(tz: string) {
  const tr = await getT();
  if (!isValidTimeZone(tz)) return { error: tr("Okänd tidszon") };
  (await cookies()).set("tz", tz, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  if (isSupabaseConfigured) {
    const profile = await getCurrentProfile();
    if (profile) {
      const supabase = await createClient();
      const { error } = await supabase.from("profiles").update({ time_zone: tz }).eq("id", profile.id);
      if (error) return { error: error.message };
    }
  }
  revalidatePath("/", "layout");
  return {};
}
