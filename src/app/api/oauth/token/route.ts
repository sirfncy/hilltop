import type { NextRequest } from "next/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { generateToken, hashToken } from "@/lib/mcp/tokens";
import { clientIp, rateLimited } from "@/lib/rateLimit";
import { jsonResponse, oauthError, OAUTH_TOKEN_NAME, pkceMatches, sha256 } from "@/lib/mcp/oauth";

/** Byter engångskoden mot en personlig nyckel (samma sort som under Inställningar). */
export async function POST(request: NextRequest) {
  if (!serviceConfigured) return oauthError("server_error", "Claude-kopplingen är inte uppsatt i Hilltop.", 503);

  if (rateLimited(`oauth-token:${clientIp(request)}`, 30, 10 * 60 * 1000)) {
    return oauthError("slow_down", "För många försök. Vänta en stund.", 429);
  }

  const form = await request.formData().catch(() => null);
  const get = (k: string) => (typeof form?.get(k) === "string" ? (form!.get(k) as string) : "");
  if (get("grant_type") !== "authorization_code") return oauthError("unsupported_grant_type", "Bara authorization_code stöds.");

  const code = get("code");
  const verifier = get("code_verifier");
  if (!code || !verifier) return oauthError("invalid_request", "code och code_verifier krävs.");

  const db = createServiceClient();
  // Koden får bara användas en gång: raden tas bort och det som returneras är det enda tillfället
  const { data: row } = await db.from("oauth_codes").delete().eq("code_hash", sha256(code)).select("*").maybeSingle();
  const invalid = () => oauthError("invalid_grant", "Koden är ogiltig eller har gått ut.");
  if (!row) return invalid();
  if (new Date(row.expires_at).getTime() < Date.now()) return invalid();
  if (row.client_id !== get("client_id") || row.redirect_uri !== get("redirect_uri")) return invalid();
  if (!pkceMatches(verifier, row.code_challenge)) return invalid();

  const { data: profile } = await db.from("profiles").select("id, active").eq("id", row.user_id).maybeSingle();
  if (!profile || profile.active === false) return invalid();

  const token = generateToken();
  const { error } = await db.from("api_tokens").insert({ user_id: row.user_id, name: OAUTH_TOKEN_NAME, token_hash: hashToken(token) });
  if (error) return oauthError("server_error", "Nyckeln kunde inte skapas.", 500);

  return jsonResponse({ access_token: token, token_type: "Bearer" });
}
