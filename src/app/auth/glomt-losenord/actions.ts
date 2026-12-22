"use server";

import { after } from "next/server";
import { appOriginForLinks, actionIp } from "@/lib/appOrigin";
import { rateLimited } from "@/lib/rateLimit";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { postmarkConfigured } from "@/lib/email/postmark";
import { sendPasswordResetEmail } from "@/lib/email/welcome";
import { getT } from "@/lib/locale";

type State = { ok?: true; error?: string };

/**
 * Skickar en länk för att välja nytt lösenord. Svarar alltid likadant oavsett om adressen
 * finns hos oss, så man inte kan leta reda på vilka konton som finns.
 */
export async function requestPasswordReset(_: unknown, formData: FormData): Promise<State> {
  const tr = await getT();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: tr("Skriv en giltig e-postadress.") };
  if (!isSupabaseConfigured) return { ok: true };
  // Högst 5 försök per kvart per adress och per IP – stoppar mejlbomber mot en kollega
  if (rateLimited(`reset-ip:${await actionIp()}`, 5, 15 * 60_000) || rateLimited(`reset-mail:${email}`, 5, 15 * 60_000)) {
    return { error: tr("För många försök. Vänta en stund och prova igen.") };
  }

  const origin = await appOriginForLinks();

  // Med Postmark skickar vi eget mejl (samma stil som övriga mejl); utan faller vi
  // tillbaka på Supabases egna mejlutskick för lösenordsåterställning.
  if (postmarkConfigured && serviceConfigured) {
    // Efter svaret: annars syns det på svarstiden om adressen har ett konto
    after(async () => {
      const { data, error } = await createServiceClient().auth.admin.generateLink({ type: "recovery", email });
      if (error || !data.properties.hashed_token) return;
      const fullName = (data.user?.user_metadata?.full_name as string | undefined) ?? email;
      await sendPasswordResetEmail({
        to: email,
        fullName,
        passwordUrl: `${origin}/auth/valj-losenord?token_hash=${encodeURIComponent(data.properties.hashed_token)}&type=recovery`,
      });
    });
    return { ok: true };
  }

  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/auth/valj-losenord` });
  return { ok: true };
}
