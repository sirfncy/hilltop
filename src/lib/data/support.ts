import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { DEFAULT_SLA_HOURS, supportInfoFromRow } from "@/lib/support";
import type { BoardCard, Epic, Person, Priority, SupportInfo } from "@/lib/types";
import { DEMO_PEOPLE } from "./people";
import { demoSupportCards } from "./supportDemo";
import { fetchIn } from "@/lib/supabase/fetchAll";

/** Ett supportärende som kort, med kundens namn. */
export type SupportTicket = BoardCard & { support: SupportInfo; project_name: string; created_at: string };

export type SupportSettings = { sla_hours: Record<Priority, number>; fallback_user_id: string | null };
export type SupportWeek = { week_start: string; user_id: string };

export type SupportDashboard = {
  tickets: SupportTicket[];
  settings: SupportSettings;
  /** Supportschemat från förra veckan och framåt */
  weeks: SupportWeek[];
  /** Den som har supporten idag (vecka i schemat, annars reserv/admin) */
  responsibleId: string | null;
  /** Anställda (inte kunder) – för schemat och tilldelning */
  staff: Person[];
  epics: Epic[];
};

const ASSIGNEE = "profiles!tasks_assignee_id_fkey(full_name)";
const REPORTER = "reporter:profiles!tasks_created_by_fkey(full_name, email, avatar_url, user_type)";
/** Lösta ärenden så här långt bakåt räknas in i statistiken */
const HISTORY_DAYS = 90;

function readSettings(row: { sla_hours?: unknown; fallback_user_id?: string | null } | null): SupportSettings {
  const raw = (row?.sla_hours ?? {}) as Partial<Record<Priority, number>>;
  const hours = (p: Priority) => (Number.isFinite(Number(raw[p])) && Number(raw[p]) > 0 ? Number(raw[p]) : DEFAULT_SLA_HOURS[p]);
  return { sla_hours: { high: hours("high"), medium: hours("medium"), low: hours("low") }, fallback_user_id: row?.fallback_user_id ?? null };
}

type Row = Record<string, unknown> & {
  id: string;
  number: number | null;
  title: string;
  project_id: string;
  board_column_id: string;
  sort_order: number;
  status: BoardCard["status"];
  created_at: string;
};

async function toTickets(rows: Row[]): Promise<SupportTicket[]> {
  if (!rows.length) return [];
  const supabase = await createClient();
  const ids = rows.map((r) => r.id);
  const [{ data: totals }, { data: commentRows }, { data: labelRows }, { data: triageRows }] = await Promise.all([
    fetchIn(ids, (chunk) => supabase.rpc("task_time_totals", { task_ids: chunk }), 500),
    fetchIn(ids, (chunk) => supabase.from("task_comments").select("task_id").in("task_id", chunk)),
    // Hela teamet hanterar support – även den som inte är med i kundens projekt ska se kundens namn och nyckel
    supabase.rpc("support_project_labels"),
    // Claudes motivering vid sorteringen (bara anställda får läsa den; saknas tabellen blir det tomt)
    fetchIn(ids, (chunk) => supabase.from("support_triage").select("task_id, note").in("task_id", chunk)),
  ]);
  const triage = new Map(((triageRows ?? []) as { task_id: string; note: string }[]).map((r) => [r.task_id, r.note]));
  const labels = new Map(((labelRows ?? []) as { id: string; name: string; code: string | null }[]).map((p) => [p.id, p]));
  const time = new Map(((totals ?? []) as { task_id: string; hours: number | string }[]).map((r) => [r.task_id, Number(r.hours)]));
  const comments = new Map<string, number>();
  for (const c of commentRows ?? []) comments.set(c.task_id, (comments.get(c.task_id) ?? 0) + 1);

  return rows.map((t) => {
    const project =
      (t.projects as { name: string; code: string | null } | null) ?? (t.project_id ? (labels.get(t.project_id as string) ?? null) : null);
    const reads = (t.task_reads as { user_id: string; seen_at: string }[] | null) ?? [];
    return {
      id: t.id,
      key: project?.code && t.number ? `${project.code}-${t.number}` : null,
      title: t.title,
      project_id: t.project_id,
      project_name: project?.name ?? "",
      board_column_id: t.board_column_id,
      sort_order: t.sort_order,
      list_order: (t.list_order as number | null) ?? t.number,
      status: t.status,
      source: (t.source as BoardCard["source"]) ?? "manual",
      estimate_hours: (t.estimate_hours as number | null) ?? null,
      due_date: (t.due_date as string | null) ?? null,
      assignee_id: (t.assignee_id as string | null) ?? null,
      assignee_name: (t.profiles as { full_name: string | null } | null)?.full_name ?? null,
      epic_id: (t.epic_id as string | null) ?? null,
      epic_name: (t.epics as { name: string } | null)?.name ?? null,
      assignee_seen_at: reads.find((r) => r.user_id === t.assignee_id)?.seen_at ?? null,
      time_spent: time.get(t.id) ?? 0,
      sprint_id: (t.sprint_id as string | null) ?? null,
      priority: ((t.priority as string) === "urgent" ? "high" : (t.priority as Priority)) ?? "medium",
      ai_generated: Boolean(t.ai_generated),
      estimate_by_ai: Boolean(t.estimate_by_ai),
      subtasks: { total: 0, done: 0, hours: 0 },
      created_at: t.created_at,
      comment_count: comments.get(t.id) ?? 0,
      support: { ...supportInfoFromRow(t)!, triage_note: triage.get(t.id) ?? null },
    };
  });
}

/** Allt till Support-sidan för anställda: öppna ärenden, lösta senaste 90 dagarna, schema och inställningar. */
export async function getSupportDashboard(todayISO: string): Promise<SupportDashboard> {
  if (!isSupabaseConfigured) {
    return {
      tickets: demoSupportCards() as SupportTicket[],
      settings: { sla_hours: DEFAULT_SLA_HOURS, fallback_user_id: null },
      weeks: demoWeeks(todayISO),
      responsibleId: "demo-erik",
      staff: DEMO_PEOPLE,
      epics: [],
    };
  }
  const supabase = await createClient();
  const since = new Date(Date.parse(todayISO + "T00:00:00Z") - HISTORY_DAYS * 86400_000).toISOString();
  const lastWeek = new Date(Date.parse(todayISO + "T12:00:00Z") - 7 * 86400_000).toISOString().slice(0, 10);

  const [ticketRes, settingsRes, weeksRes, responsibleRes, staffRes, epicsRes] = await Promise.all([
    supabase
      .from("tasks")
      .select(`*, projects(name, code), epics(name), task_reads(user_id, seen_at), ${ASSIGNEE}, ${REPORTER}`)
      .eq("is_support", true)
      .is("parent_id", null)
      .or(`status.neq.done,resolved_at.gte."${since}"`)
      .order("sla_due_at", { ascending: true }),
    supabase.from("support_settings").select("sla_hours, fallback_user_id").maybeSingle(),
    supabase.from("support_weeks").select("week_start, user_id").gte("week_start", lastWeek).order("week_start"),
    supabase.rpc("support_responsible"),
    supabase.from("profiles").select("id, full_name, email, avatar_url, user_type").eq("active", true).neq("user_type", "kund").order("full_name"),
    supabase.from("epics").select("id, project_id, name, color").order("name"),
  ]);
  // En tom kö ska betyda att inget väntar, inte att databasen svarade fel
  if (ticketRes.error) throw new Error(`getSupportDashboard: ${ticketRes.error.message}`);

  return {
    tickets: await toTickets((ticketRes.data ?? []) as Row[]),
    settings: readSettings(settingsRes.data),
    weeks: (weeksRes.data ?? []) as SupportWeek[],
    responsibleId: (responsibleRes.data as string | null) ?? null,
    staff: (staffRes.data ?? []) as Person[],
    epics: (epicsRes.data ?? []) as Epic[],
  };
}

/** Kundens supportärenden i projektet (kundportalen) och svarstiderna att visa i formuläret. */
export async function getCustomerSupport(projectId: string): Promise<{ tickets: SupportTicket[]; settings: SupportSettings }> {
  if (!isSupabaseConfigured) {
    return { tickets: demoSupportCards(projectId) as SupportTicket[], settings: { sla_hours: DEFAULT_SLA_HOURS, fallback_user_id: null } };
  }
  const supabase = await createClient();
  const [ticketRes, settingsRes] = await Promise.all([
    supabase
      .from("tasks")
      .select(`*, projects(name, code), epics(name), task_reads(user_id, seen_at), ${ASSIGNEE}, ${REPORTER}`)
      .eq("is_support", true)
      .eq("project_id", projectId)
      .is("parent_id", null)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("support_settings").select("sla_hours, fallback_user_id").maybeSingle(),
  ]);
  if (ticketRes.error) throw new Error(`getCustomerSupport: ${ticketRes.error.message}`);
  return { tickets: await toTickets((ticketRes.data ?? []) as Row[]), settings: readSettings(settingsRes.data) };
}

function demoWeeks(todayISO: string): SupportWeek[] {
  const d = new Date(todayISO + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const people = ["demo-erik", "demo-maja", "demo-omar", "demo-sara"];
  return people.map((user_id, i) => {
    const w = new Date(d);
    w.setUTCDate(w.getUTCDate() + i * 7);
    return { week_start: w.toISOString().slice(0, 10), user_id };
  });
}
