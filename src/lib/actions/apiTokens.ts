"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Result = { error?: string };

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/** Tar bort (spärrar) en av mina nycklar. Claude kommer inte åt Hilltop med den längre. */
export async function deleteApiToken(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget att ta bort.") };
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase.from("api_tokens").delete().eq("id", id).eq("user_id", user.id).select("id");
  if (error || !data?.length) return { error: tr("Nyckeln kunde inte tas bort.") };
  revalidatePath("/installningar");
  return {};
}

/** "Koppla från" Claude: tar bort alla mina nycklar. */
export async function deleteAllApiTokens(): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget att ta bort.") };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("api_tokens").delete().eq("user_id", user.id);
  if (error) return { error: tr("Kopplingen kunde inte tas bort.") };
  revalidatePath("/installningar");
  return {};
}
