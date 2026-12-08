"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, devSwitcherEnabled } from "@/lib/dev/admin";

type Result = { error?: string };

/**
 * Loggar in som en annan användare utan lösenord (endast lokal utveckling).
 * Skapar en engångsinloggning med den hemliga nyckeln och löser in den direkt.
 */
export async function switchAccount(userId: string): Promise<Result> {
  const tr = await getT();
  if (!devSwitcherEnabled) return { error: tr("Kontoväxlaren är avstängd.") };
  const admin = createAdminClient();

  const { data: target, error: userError } = await admin.auth.admin.getUserById(userId);
  if (userError || !target.user?.email) return { error: tr("Användaren hittades inte.") };

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: target.user.email,
  });
  if (linkError || !link.properties?.hashed_token) return { error: tr("Kunde inte skapa inloggning.") };

  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  const { error } = await supabase.auth.verifyOtp({ type: "email", token_hash: link.properties.hashed_token });
  if (error) return { error: tr("Inloggningen misslyckades.") };

  revalidatePath("/", "layout");
  return {};
}
