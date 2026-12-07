"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { CODE_LIFETIME_MS, getClient, randomId, sha256 } from "@/lib/mcp/oauth";

/**
 * Användaren trycker Tillåt eller Avbryt. Allt från formuläret kontrolleras om
 * (klient, redirect_uri, PKCE) – inget där litas på – och inloggningen kommer från cookien.
 */
export async function decide(formData: FormData) {
  const field = (k: string) => String(formData.get(k) ?? "");
  const clientId = field("client_id");
  const redirectUri = field("redirect_uri");
  const challenge = field("code_challenge");
  const state = field("state");

  const client = await getClient(clientId);
  if (!client || !client.redirect_uris.includes(redirectUri) || !challenge || field("code_challenge_method") !== "S256") {
    redirect("/oauth/authorize?fel=ogiltig");
  }

  const back = new URL(redirectUri);
  if (state) back.searchParams.set("state", state);

  if (field("decision") !== "allow") {
    back.searchParams.set("error", "access_denied");
    redirect(back.toString());
  }

  if (!serviceConfigured) redirect("/oauth/authorize?fel=ogiltig");
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");

  const code = randomId(32);
  const { error } = await createServiceClient().from("oauth_codes").insert({
    code_hash: sha256(code),
    user_id: data.user.id,
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    expires_at: new Date(Date.now() + CODE_LIFETIME_MS).toISOString(),
  });
  if (error) {
    back.searchParams.set("error", "server_error");
    redirect(back.toString());
  }

  back.searchParams.set("code", code);
  redirect(back.toString());
}
