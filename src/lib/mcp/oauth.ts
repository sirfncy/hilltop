import { createHash, randomBytes } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * OAuth för Claude-kopplingen (MCP): dynamisk registrering, godkännande-sida och
 * kod → nyckel. Själva nyckeln är en vanlig API-nyckel (hlt_…) i api_tokens, så
 * resten av kopplingen (behörigheter, "Koppla från") fungerar som förut.
 */

export const OAUTH_TOKEN_NAME = "Claude (inloggning)";
export const CODE_LIFETIME_MS = 10 * 60 * 1000;

export function sha256(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function randomId(bytes = 24) {
  return randomBytes(bytes).toString("base64url");
}

/** PKCE (S256): base64url(sha256(verifier)) ska vara samma som challenge. */
export function pkceMatches(verifier: string, challenge: string) {
  if (verifier.length < 43 || verifier.length > 128) return false;
  return createHash("sha256").update(verifier, "utf8").digest("base64url") === challenge;
}

const CLAUDE_HOSTS = ["claude.ai", "claude.com"];

/** Bara Claude (claude.ai och claude.com) och den egna datorn (Claude Code) kan kopplas. Inga andra sajter. */
export function isAllowedRedirectUri(uri: string) {
  try {
    const u = new URL(uri);
    if (u.hash || u.username || u.password) return false;
    if (u.protocol === "https:") return CLAUDE_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

export async function getClient(clientId: string) {
  if (!clientId || clientId.length > 200) return null;
  const { data } = await createServiceClient()
    .from("oauth_clients")
    .select("client_id, client_name, redirect_uris")
    .eq("client_id", clientId)
    .maybeSingle();
  return (data as { client_id: string; client_name: string; redirect_uris: string[] } | null) ?? null;
}

/** Efter inloggning får man bara skickas vidare till en sida i appen (t.ex. ett ärende från ett mejl), aldrig till en annan adress. */
export function safeNext(next: unknown): string | null {
  if (typeof next !== "string" || !/^\/[^/\\]/.test(next) || next.includes("//")) return null;
  // Inga styrtecken (tab, radbrytning …) och inga bakåtsnedstreck: webbläsare kan tolka dem som en annan adress
  if (/[\x00-\x1f\x7f\\]/.test(next)) return null;
  try {
    if (new URL(next, "http://x").origin !== "http://x") return null;
  } catch {
    return null;
  }
  return next;
}

export function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}

export function oauthError(error: string, description: string, status = 400) {
  return jsonResponse({ error, error_description: description }, status);
}
