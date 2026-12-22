import { createHash, randomBytes } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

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

export type ClaudeConnectionInfo = { id: string; name: string; created_at: string; last_used_at: string | null };

/** Mina kopplingar till Claude (utan nycklarna) – visas under Profilinställningar. */
export async function getClaudeConnections(): Promise<ClaudeConnectionInfo[]> {
  if (!isSupabaseConfigured) {
    return [
      { id: "demo-1", name: "Claude", created_at: "2026-10-05T08:00:00Z", last_used_at: "2026-12-01T09:00:00Z" },
      { id: "demo-2", name: "Claude Code", created_at: "2026-11-12T08:00:00Z", last_used_at: null },
    ];
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("api_tokens").select("id, name, created_at, last_used_at").order("created_at", { ascending: false });
  if (error) console.error("getClaudeConnections:", error.message);
  return (data ?? []) as ClaudeConnectionInfo[];
}
