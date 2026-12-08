"use server";

import { revalidatePath } from "next/cache";
import { revokeToken } from "@/lib/google";
import { decryptSecret } from "@/lib/crypto";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getT } from "@/lib/locale";

/** Tar bort kopplingen till Google och drar tillbaka Hilltops åtkomst hos Google. */
export async function disconnectGoogle(): Promise<{ error?: string }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget att koppla från.") };
  const supabase = await createClient();
  const { data: conn } = await supabase.from("google_connections").select("user_id, refresh_token").maybeSingle();
  if (!conn) return {};
  await revokeToken(decryptSecret(conn.refresh_token));
  const { error } = await supabase.from("google_connections").delete().eq("user_id", conn.user_id);
  if (error) return { error: tr("Kopplingen kunde inte tas bort.") };
  revalidatePath("/installningar");
  revalidatePath("/veckoplan");
  return {};
}
