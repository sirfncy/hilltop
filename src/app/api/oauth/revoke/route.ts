import type { NextRequest } from "next/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { hashToken, TOKEN_PREFIX } from "@/lib/mcp/tokens";
import { clientIp, rateLimited } from "@/lib/rateLimit";
import { jsonResponse, oauthError } from "@/lib/mcp/oauth";

/** Kopplas Hilltop från i Claude spärras nyckeln här. Svaret är alltid detsamma, även för en okänd nyckel (RFC 7009). */
export async function POST(request: NextRequest) {
  if (!serviceConfigured) return oauthError("server_error", "Claude-kopplingen är inte uppsatt i Hilltop.", 503);
  if (rateLimited(`oauth-revoke:${clientIp(request)}`, 30, 10 * 60 * 1000)) return oauthError("slow_down", "För många försök. Vänta en stund.", 429);
  const form = await request.formData().catch(() => null);
  const token = form?.get("token");
  if (typeof token !== "string" || !token) return oauthError("invalid_request", "token krävs.");
  if (token.startsWith(TOKEN_PREFIX)) {
    const { error } = await createServiceClient().from("api_tokens").delete().eq("token_hash", hashToken(token));
    if (error) return oauthError("server_error", "Nyckeln kunde inte tas bort.", 503);
  }
  return jsonResponse({});
}
