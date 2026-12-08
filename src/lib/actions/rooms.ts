"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { syncRooms } from "@/lib/rooms";
import { getT } from "@/lib/locale";

/**
 * Admin: hämta mötesrummen från organisationens rumskatalog i Google nu.
 * needsConsent = Google-kopplingen saknar rumsbehörigheten; skicka då personen till /api/google/connect?rum=1.
 */
export async function syncRoomsNow(): Promise<{ count?: number; error?: string; needsConsent?: boolean }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inga rum hämtas.") };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if (profile?.role !== "admin") return { error: tr("Bara admin kan hämta rum.") };

  const res = await syncRooms(supabase, auth.user.id);
  if (res.error === "no_access" || res.error === "no_google") return { needsConsent: true };
  if (res.error) return { error: tr("Rummen kunde inte hämtas från Google. Försök igen.") };
  revalidatePath("/installningar");
  return { count: res.count };
}
