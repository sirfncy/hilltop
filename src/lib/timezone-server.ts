import { cache } from "react";
import { cookies } from "next/headers";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { safeTz } from "@/lib/timezone";

/**
 * Inloggad användares tidszon: profilen i första hand, annars webbläsarens
 * (cookien "tz" som TimeZoneSync sätter), annars Stockholm.
 * Dynamisk – använd under <Suspense> eller efter await connection().
 */
export const getTimeZone = cache(async (): Promise<string> => {
  const cookieTz = (await cookies()).get("tz")?.value;
  if (!isSupabaseConfigured) return safeTz(cookieTz);
  const profile = await getCurrentProfile();
  if (!profile) return safeTz(cookieTz);
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("time_zone").eq("id", profile.id).maybeSingle();
  return safeTz((data as { time_zone?: string } | null)?.time_zone ?? cookieTz);
});
