"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { DESKTOP_DEEP_LINK, DESKTOP_LOGIN_MINUTES, validDesktopState } from "@/lib/desktopLogin";
import { desktopStateHash } from "@/lib/desktopLoginServer";

/**
 * Knappen på /auth/desktop/bekrafta: gör en engångsnyckel för det inloggade kontot och skickar koden
 * tillbaka till appen (hilltop://auth). Körs bara av ett eget klick på sidan – en länk räcker inte.
 */
export async function approveDesktopLogin(state: string) {
  if (!validDesktopState(state) || !serviceConfigured) redirect("/login?fel=google");
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email) redirect("/login?fel=google");

  // Engångsnyckel för kontot (skickas inte som mejl – används bara av appen, och bara en gång)
  const service = createServiceClient();
  const { data: link, error } = await service.auth.admin.generateLink({ type: "magiclink", email: data.user.email });
  const token = link?.properties?.hashed_token;
  if (error || !token) {
    console.error("approveDesktopLogin:", error?.message);
    redirect("/login?fel=google");
  }
  // Beviset finns bara i adressen som öppnar appen på den här datorn: den som skickat en länk till någon annan
  // får aldrig se det, och kan därför inte hämta inloggningen även om personen råkar godkänna.
  const proof = randomBytes(32).toString("base64url");
  // Nyckeln stannar på servern; appen hämtar den med sin kod. Gamla rader städas samtidigt.
  const expired = new Date(Date.now() - DESKTOP_LOGIN_MINUTES * 60_000).toISOString();
  const [{ error: saveError }] = await Promise.all([
    service.from("desktop_logins").upsert({ state_hash: desktopStateHash(state), proof_hash: desktopStateHash(proof), token_hash: token, created_at: new Date().toISOString() }),
    service.from("desktop_logins").delete().lt("created_at", expired),
  ]);
  if (saveError) {
    console.error("approveDesktopLogin:", saveError.message);
    redirect("/login?fel=google");
  }
  const to = `${DESKTOP_DEEP_LINK}?${new URLSearchParams({ state, proof })}`;
  redirect(`/auth/desktop/klart?${new URLSearchParams({ to })}`);
}
