"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { generateToken, hashToken } from "@/lib/mcp/tokens";

type Result = { error?: string };

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/**
 * Skapar en ny API-nyckel för Claude. Själva nyckeln returneras bara här,
 * en gång – i databasen sparas enbart hashen.
 */
export async function createApiToken(name: string): Promise<Result & { token?: string }> {
  const tr = await getT();
  const clean = name.trim().slice(0, 80);
  if (!clean) return { error: tr("Ge nyckeln ett namn, t.ex. ”Claude på jobbdatorn”.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inga nycklar kan skapas.") };
  const { supabase, user } = await requireUser();

  const token = generateToken();
  const { error } = await supabase
    .from("api_tokens")
    .insert({ user_id: user.id, name: clean, token_hash: hashToken(token) });
  if (error) return { error: tr("Nyckeln kunde inte skapas.") };

  revalidatePath("/installningar");
  return { token };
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
