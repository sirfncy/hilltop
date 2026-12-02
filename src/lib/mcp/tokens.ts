import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { serviceConfigured } from "@/lib/supabase/service";

/**
 * Personliga API-nycklar för Claude-kopplingen (MCP).
 * Nyckeln visas en gång; i databasen sparas bara dess sha256-hash.
 */

export const TOKEN_PREFIX = "hlt_";

/** Ny nyckel: "hlt_" + 32 slumpade byte (base64url). */
export function generateToken() {
  return TOKEN_PREFIX + randomBytes(32).toString("base64url");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export type ApiTokenInfo = {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
};

export type ClaudeConnectionStatus = "demo" | "missing-key" | "ready";

/** Data till <ClaudeConnection>: om kopplingen går att använda + mina nycklar. */
export async function getClaudeConnection(): Promise<{ status: ClaudeConnectionStatus; tokens: ApiTokenInfo[] }> {
  if (!isSupabaseConfigured) return { status: "demo", tokens: [] };
  const supabase = await createClient();
  const { data } = await supabase
    .from("api_tokens")
    .select("id, name, created_at, last_used_at")
    .order("created_at", { ascending: false });
  return {
    status: serviceConfigured ? "ready" : "missing-key",
    tokens: (data ?? []) as ApiTokenInfo[],
  };
}
