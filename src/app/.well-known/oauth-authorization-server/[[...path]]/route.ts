import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/mcp/oauth";

/** Adresserna Claude behöver för att registrera sig, skicka dig till inloggning och hämta nyckeln. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  return jsonResponse({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  });
}
