import { cache } from "react";
import { cookies } from "next/headers";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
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
  return safeTz(profile.time_zone ?? cookieTz);
});
