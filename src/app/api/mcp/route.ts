import type { NextRequest } from "next/server";
import { serviceConfigured } from "@/lib/supabase/service";
import { clientIp, rateLimited } from "@/lib/rateLimit";
import { authenticate } from "@/lib/mcp/access";
import { ERR, handleMessage, isRequest, rpcError, type JsonRpcResponse } from "@/lib/mcp/protocol";

/**
 * Claude-kopplingen (MCP-server). Lägg till i Claude som egen connector:
 *   https://<din-hilltop>/api/mcp
 * Nyckeln skickas bara som "Authorization: Bearer hlt_…" – aldrig i adressen, där den
 * skulle hamna i serverloggar och historik.
 * Utan nyckel svarar vi 401 med en länk till OAuth-inloggningen (/oauth/authorize),
 * så att var och en loggar in med sitt Hilltop-konto.
 */

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function json(body: JsonRpcResponse | JsonRpcResponse[], status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });
}

function readToken(request: NextRequest) {
  const header = request.headers.get("authorization");
  const bearer = header?.match(/^Bearer\s+(\S+)$/i)?.[1];
  return bearer ?? "";
}

function challenge(request: NextRequest) {
  return `Bearer resource_metadata="${request.nextUrl.origin}/.well-known/oauth-protected-resource/api/mcp"`;
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(rpcError(null, ERR.parse, "Ogiltig JSON"), 400);
  }

  const batch = Array.isArray(body);
  const messages = batch ? (body as unknown[]) : [body];
  // Ett anrop får inte bära hur många uppdrag som helst (varje uppdrag gör flera databasfrågor)
  if (!messages.length || messages.length > 50 || !messages.every(isRequest)) {
    return json(rpcError(null, ERR.invalidRequest, "Ogiltigt JSON-RPC-anrop"), 400);
  }
  const firstId = messages[0].id ?? null;

  if (!serviceConfigured) {
    return json(rpcError(firstId, ERR.unavailable, "Claude-kopplingen är inte uppsatt i Hilltop (demoläge eller SUPABASE_SECRET_KEY saknas)."), 503);
  }

  const ip = clientIp(request);
  // Vanlig användning: högst 600 anrop per minut och IP. Gissning av nycklar: högst 20 felaktiga försök per kvart (nedan).
  if (rateLimited(`mcp-all:${ip}`, 600, 60 * 1000)) return json(rpcError(firstId, ERR.unavailable, "För många anrop. Vänta en stund."), 429);
  const ctx = await authenticate(readToken(request)).catch(() => null);
  if (!ctx) {
    if (rateLimited(`mcp-bad:${ip}`, 20, 15 * 60 * 1000)) return json(rpcError(firstId, ERR.unavailable, "För många felaktiga försök. Vänta en stund."), 429);
    // resource_metadata får Claude att öppna inloggningen (OAuth) i stället för att be om en nyckel
    return json(rpcError(firstId, ERR.unauthorized, "Ogiltig eller borttagen API-nyckel. Skapa en ny under Inställningar i Hilltop."), 401, {
      "WWW-Authenticate": challenge(request),
    });
  }

  const responses: JsonRpcResponse[] = [];
  for (const msg of messages) {
    const res = await handleMessage(ctx, msg);
    if (res) responses.push(res);
  }

  // Bara notiser (t.ex. notifications/initialized): 202 utan innehåll
  if (!responses.length) return new Response(null, { status: 202 });
  return json(batch ? responses : responses[0]);
}

/**
 * Ingen server-till-klient-ström: bara POST stöds. Utan nyckel svarar vi ändå 401 med
 * inloggningslänken, så att klienter som provar GET först också hittar OAuth.
 */
async function methodNotAllowed(request: NextRequest) {
  if (serviceConfigured) {
    const ctx = await authenticate(readToken(request)).catch(() => null);
    if (!ctx) {
      return new Response(null, { status: 401, headers: { "WWW-Authenticate": challenge(request) } });
    }
  }
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

export const GET = methodNotAllowed;
export const DELETE = methodNotAllowed;
