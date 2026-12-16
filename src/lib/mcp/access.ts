import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { safeTz } from "@/lib/timezone";
import { hashToken, TOKEN_PREFIX } from "./tokens";

/**
 * Behörighet för Claude-kopplingen. MCP-routen använder service-klienten
 * (förbi RLS), så samma regler som RLS-policyerna kontrolleras här i koden:
 *  · Projekt:   admin eller medlem i projektet (projects_read).
 *  · Ärenden:   tilldelad, skapare, medlem i projektet, admin/projektledare, eller – för anställda –
 *               supportärenden (tasks_read/tasks_update).
 *  · Tid:       bara egen tid (time_insert/time_read för egen rad).
 */

/** Hur länge en nyckel får ligga oanvänd innan den slutar gälla. */
const TOKEN_IDLE_MS = 180 * 24 * 60 * 60 * 1000;

export type Db = ReturnType<typeof createServiceClient>;

export type McpContext = {
  db: Db;
  userId: string;
  isAdmin: boolean;
  /** tasks_read/tasks_update släpper igenom admin och projektledare */
  seesAllTasks: boolean;
  /** Kunder får läsa men inte rapportera tid eller skapa ärenden (samma som i appen) */
  isCustomer: boolean;
  memberProjectIds: string[];
  /** Användarens tidszon (från profilen) – för "idag" */
  timeZone: string;
};

export type TaskRow = {
  id: string;
  title: string;
  status: string;
  number: number | null;
  estimate_hours: number | null;
  priority: string | null;
  project_id: string | null;
  board_column_id: string | null;
  assignee_id: string | null;
  created_by: string | null;
  due_date: string | null;
  is_support: boolean;
};

export const TASK_COLUMNS =
  "id, title, status, number, estimate_hours, priority, project_id, board_column_id, assignee_id, created_by, due_date, is_support";

/**
 * Kort minne per server-instans: Claude gör flera anrop i rad (initialize, tools/list, tools/call …),
 * och utan minnet kostar varje anrop fyra databasfrågor innan verktyget ens börjar. 30 sekunder är
 * kort nog att en borttagen nyckel, en avstängd användare eller ett nytt projektmedlemskap slår igenom
 * nästan direkt.
 */
const CACHE_MS = 30 * 1000;
const cache = new Map<string, { ctx: McpContext; at: number }>();

/** Slår upp nyckeln (hash) och bygger användarens behörighet. null = ogiltig nyckel. */
export async function authenticate(token: string): Promise<McpContext | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length < 20 || token.length > 200) return null;
  const hash = hashToken(token);
  const hit = cache.get(hash);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.ctx;

  const db = createServiceClient();
  const { data: row } = await db
    .from("api_tokens")
    .select("id, user_id, last_used_at, created_at")
    .eq("token_hash", hash)
    .maybeSingle();
  if (!row) return null;
  // En nyckel går ut först när den legat oanvänd i 180 dagar. Används den förlängs den av sig själv,
  // så den som använder Claude jämt behöver aldrig byta nyckel.
  const lastSeen = new Date(row.last_used_at ?? row.created_at).getTime();
  if (Date.now() - lastSeen > TOKEN_IDLE_MS) return null;

  // Profil och medlemskap samtidigt
  const [{ data: profile }, { data: members }] = await Promise.all([
    db.from("profiles").select("id, role, active, user_type, time_zone").eq("id", row.user_id).maybeSingle(),
    db.from("project_members").select("project_id").eq("user_id", row.user_id),
  ]);
  if (!profile || profile.active === false) return null;

  // Senast använd – högst var femte minut, och efter svaret så att Claude inte väntar på skrivningen
  const last = row.last_used_at ? new Date(row.last_used_at).getTime() : 0;
  if (Date.now() - last > 5 * 60 * 1000) {
    after(async () => {
      await db.from("api_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
    });
  }

  const ctx: McpContext = {
    db,
    userId: profile.id,
    isAdmin: profile.role === "admin",
    seesAllTasks: profile.role === "admin" || profile.role === "projektledare",
    isCustomer: profile.user_type === "kund",
    memberProjectIds: (members ?? []).map((m) => m.project_id as string),
    timeZone: safeTz((profile as { time_zone?: string | null }).time_zone),
  };
  if (cache.size > 500) cache.clear();
  cache.set(hash, { ctx, at: Date.now() });
  return ctx;
}

export function canSeeProject(ctx: McpContext, projectId: string) {
  return ctx.isAdmin || ctx.memberProjectIds.includes(projectId);
}

/** Samma villkor som tasks_read och tasks_update. */
export function canSeeTask(ctx: McpContext, t: Pick<TaskRow, "assignee_id" | "created_by" | "project_id" | "is_support">) {
  return (
    ctx.seesAllTasks ||
    t.assignee_id === ctx.userId ||
    t.created_by === ctx.userId ||
    (t.project_id !== null && ctx.memberProjectIds.includes(t.project_id)) ||
    (t.is_support && !ctx.isCustomer)
  );
}

/** Ärenden användaren får se (kalenderhändelser räknas inte). */
export function visibleTasks(ctx: McpContext) {
  const q = ctx.db.from("tasks").select(TASK_COLUMNS).eq("is_event", false);
  if (ctx.seesAllTasks) return q;
  const parts = [`assignee_id.eq.${ctx.userId}`, `created_by.eq.${ctx.userId}`];
  if (ctx.memberProjectIds.length) parts.push(`project_id.in.(${ctx.memberProjectIds.join(",")})`);
  // Supportärenden hanteras av hela teamet (som i appen)
  if (!ctx.isCustomer) parts.push("is_support.eq.true");
  return q.or(parts.join(","));
}
