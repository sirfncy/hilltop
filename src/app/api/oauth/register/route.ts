import type { NextRequest } from "next/server";
import { serviceConfigured, createServiceClient } from "@/lib/supabase/service";
import { clientIp, rateLimited } from "@/lib/rateLimit";
import { isAllowedRedirectUri, jsonResponse, oauthError, randomId } from "@/lib/mcp/oauth";

/** Claude registrerar sig själv här första gången (dynamisk klientregistrering). */
export async function POST(request: NextRequest) {
  if (!serviceConfigured) return oauthError("server_error", "Claude-kopplingen är inte uppsatt i Hilltop.", 503);

  if (rateLimited(`oauth-register:${clientIp(request)}`, 10, 60 * 60 * 1000)) {
    return oauthError("slow_down", "För många registreringar. Försök igen senare.", 429);
  }
  // Tak för hela systemet: ingen ska kunna fylla databasen med påhittade appar
  const { count } = await createServiceClient()
    .from("oauth_clients")
    .select("client_id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
  if ((count ?? 0) >= 100) return oauthError("slow_down", "För många registreringar. Försök igen senare.", 429);

  const body = (await request.json().catch(() => null)) as { redirect_uris?: unknown; client_name?: unknown } | null;
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === "string") : [];
  if (!uris.length || uris.length > 10 || !uris.every(isAllowedRedirectUri)) {
    return oauthError("invalid_redirect_uri", "Ogiltiga redirect_uris.");
  }
  const name = typeof body?.client_name === "string" && body.client_name.trim() ? body.client_name.trim().slice(0, 80) : "Claude";

  const clientId = randomId(18);
  const { error } = await createServiceClient()
    .from("oauth_clients")
    .insert({ client_id: clientId, client_name: name, redirect_uris: uris });
  if (error) return oauthError("server_error", "Registreringen misslyckades.", 500);

  return jsonResponse(
    {
      client_id: clientId,
      client_name: name,
      redirect_uris: uris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201,
  );
}
