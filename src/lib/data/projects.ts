import { cache } from "react";
import { createClient, getAuth } from "@/lib/supabase/server";
import { projectMoney } from "@/lib/data/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { dayRangeUtc, todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { DEMO_PEOPLE } from "./people";
import { supportInfoFromRow } from "@/lib/support";
import { demoSupportCards } from "./supportDemo";
import type { BoardCard, BoardColumn, BoardView, Epic, Project, ProjectSummary, ProjectTask, Sprint, Task } from "@/lib/types";
import { fetchAll, fetchIn } from "@/lib/supabase/fetchAll";

const ASSIGNEE = "profiles!tasks_assignee_id_fkey(full_name)";
const CARD_COLUMNS =
  "id, number, jira_issue_key, title, project_id, board_column_id, sort_order, list_order, in_backlog, status, source, estimate_hours, due_date, assignee_id, epic_id, sprint_id, priority, ai_generated, estimate_by_ai, created_at, completed_at, created_by, is_support, support_type, support_url, sla_due_at, first_response_at, started_at, resolved_at" as const;

const taskKey = (code: string | null | undefined, number: number | null, jiraKey?: string | null) =>
  jiraKey ?? (code && number ? `${code}-${number}` : null);

const nameOf = (profiles: unknown) => (profiles as { full_name: string | null } | null)?.full_name ?? null;

/**
 * Alla projekt med antal tasks. Pausade projekt syns ingenstans utom i projektlistan
 * (includePaused), där de är tydligt markerade.
 * Tar en boolean (inte ett options-objekt) så att React cache() kan memoisera per
 * request – sidomenyn och själva sidan efterfrågar ofta samma lista.
 */
export const getProjects = cache(async (includePaused = false): Promise<ProjectSummary[]> => {
  if (!isSupabaseConfigured) {
    return DEMO_PROJECTS.filter((p) => includePaused || (p.status as ProjectSummary["status"]) !== "pausat").map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      status: p.status,
      support_enabled: true,
    }));
  }

  const supabase = await createClient();
  let query = supabase.from("projects").select("id, name, code, status, icon_url, support_enabled").order("name", { ascending: true });
  if (!includePaused) query = query.neq("status", "pausat");
  const { data, error } = await query;

  if (error) {
    // Hellre felsidan (med "Försök igen") än en tom lista som ser ut som att inga kunder finns
    console.error("getProjects:", error.message);
    throw new Error("Kunderna kunde inte hämtas.");
  }
  // Bara det listor och menyer visar – inga ärenden eller medlemmar (frågan körs på nästan varje sida)
  return data as ProjectSummary[];
});

/** Ett projekt med inställningar. Tasks hämtas med getBoardView(projektId). */
export async function getProject(id: string): Promise<Project | null> {
  if (!isSupabaseConfigured) {
    const p = DEMO_PROJECTS.find((d) => d.id === id);
    return p
      ? {
          id: p.id,
          name: p.name,
          code: p.code,
          status: p.status,
          billable: p.rate !== null,
          support_enabled: true,
          owner_id: null,
          project_manager_id: null,
          work_mode: p.mode,
          drive_folder_id: null,
          drive_folder_name: null,
          hourly_rate: p.rate,
          budget: p.budget ?? null,
        }
      : null;
  }

  const supabase = await createClient();
  const [{ data, error }, money] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, code, icon_url, status, billable, support_enabled, owner_id, project_manager_id, work_mode, drive_folder_id, drive_folder_name")
      .eq("id", id)
      .maybeSingle(),
    projectMoney(supabase, [id]),
  ]);
  if (error || !data) {
    if (error) console.error("getProject:", error.message);
    return null;
  }
  const row = data as Record<string, unknown>;
  return {
    id: row.id as string,
    name: row.name as string,
    code: (row.code as string | null) ?? null,
    icon_url: (row.icon_url as string | null) ?? null,
    status: row.status as ProjectSummary["status"],
    billable: row.billable !== false,
    support_enabled: row.support_enabled !== false,
    owner_id: (row.owner_id as string | null) ?? null,
    project_manager_id: (row.project_manager_id as string | null) ?? null,
    work_mode: row.work_mode === "continuous" ? "continuous" : "sprint",
    drive_folder_id: (row.drive_folder_id as string | null) ?? null,
    drive_folder_name: (row.drive_folder_name as string | null) ?? null,
    hourly_rate: money.get(id)?.hourly_rate ?? null,
    budget: money.get(id)?.budget ?? null,
  };
}

/**
 * Brädvy för ett projekt, eller för alla projekt (projectId = null).
 * I "alla" slås kolumner med samma namn ihop till en.
 * Ärenden i stängda sprintar visas inte på brädet (men i projektets lista: includeClosedSprints).
 */
export async function getBoardView(
  projectId: string | null,
  { includeClosedSprints = false }: { includeClosedSprints?: boolean } = {},
): Promise<BoardView> {
  if (!isSupabaseConfigured) return demoBoardView(projectId, includeClosedSprints);

  const supabase = await createClient();
  let query = supabase
    .from("boards")
    .select("id, project_id, projects!inner(code, status, work_mode), board_columns(id, name, position, task_status)")
    .order("created_at", { ascending: true });
  if (projectId) query = query.eq("project_id", projectId);
  else query = query.neq("projects.status", "pausat"); // pausade projekt syns inte på "Alla projekt"

  const { data: boards, error } = await query;
  if (error) {
    console.error("getBoardView:", error.message);
    throw new Error("Brädet kunde inte hämtas.");
  }

  const columns = new Map<string, BoardColumn & { position: number }>();
  const codeByProject: Record<string, string | null> = {};
  const continuous = new Set<string>();
  for (const board of boards) {
    if (!board.project_id) continue;
    if ((board.projects as unknown as { work_mode?: string } | null)?.work_mode === "continuous") continuous.add(board.project_id);
    codeByProject[board.project_id] = (board.projects as unknown as { code: string | null } | null)?.code ?? null;
    for (const c of board.board_columns as { id: string; name: string; position: number; task_status: Task["status"] | null }[]) {
      const key = c.name.trim().toLowerCase();
      const existing = columns.get(key);
      if (existing) {
        existing.byProject[board.project_id] ??= c.id;
        existing.position = Math.min(existing.position, c.position);
      } else {
        columns.set(key, { key, name: c.name, task_status: c.task_status, position: c.position, byProject: { [board.project_id]: c.id } });
      }
    }
  }

  const sorted = [...columns.values()].sort((a, b) => a.position - b.position).map((c) => ({ key: c.key, name: c.name, task_status: c.task_status, byProject: c.byProject }));
  const realIds = sorted.flatMap((c) => Object.values(c.byProject));
  const projectIds = Object.keys(codeByProject);
  // Epics, ärenden och sprintar hämtas samtidigt
  const [{ data: epicRows }, { data: tasks, error: taskError }, { data: sprintRows, error: sprintError }] = await Promise.all([
    projectIds.length
      ? supabase.from("epics").select("id, project_id, name, color").in("project_id", projectIds).order("name")
      : Promise.resolve({ data: [] }),
    realIds.length
      ? // Alla sidor: en kund med över 1000 ärenden tappade annars kort från brädet och listorna
        fetchAll((from, to) =>
          supabase
            .from("tasks")
            .select(
              // Bara det korten visar – beskrivningarna kan vara långa och behövs först när ärendet öppnas
              `${CARD_COLUMNS}, sprints!tasks_sprint_id_fkey(status), epics(name), task_reads(user_id, seen_at), ${ASSIGNEE}`,
            )
            .in("board_column_id", realIds)
            .is("parent_id", null)
            .order("sort_order", { ascending: true })
            .order("id")
            .range(from, to),
        )
      : Promise.resolve({ data: [], error: null }),
    projectIds.length
      ? supabase.from("sprints").select("id, project_id, name, starts_on, ends_on, status").in("project_id", projectIds).order("starts_on", { ascending: true, nullsFirst: false })
      : Promise.resolve({ data: [], error: null }),
  ]);
  // Hellre felsidan än ett tomt bräde (epics är bara etiketter och får saknas)
  if (taskError) throw new Error(`getBoardView tasks: ${taskError.message}`);
  if (sprintError) throw new Error(`getBoardView sprints: ${sprintError.message}`);
  const epics = (epicRows ?? []) as Epic[];
  const sprints = (sprintRows ?? []) as (Sprint & { status: string; project_id: string })[];
  const activeIds = new Set(sprints.filter((sp) => sp.status === "active").map((sp) => sp.id));
  const projectsInSprint = new Set(sprints.filter((sp) => sp.status === "active").map((sp) => sp.project_id));
  const active = projectId ? sprints.find((sp) => sp.status === "active" && sp.project_id === projectId) : undefined;
  const activeSprint: Sprint | null = active ? { id: active.id, name: active.name, starts_on: active.starts_on, ends_on: active.ends_on } : null;

  // Förberedd sprint som ligger först – öppnas i Konfigurera sprint (syns inte på brädet förrän den startas)
  const planned = projectId ? sprints.find((sp) => sp.status === "planned" && sp.project_id === projectId) : undefined;
  const plannedSprint: Sprint | null = planned ? { id: planned.id, name: planned.name, starts_on: planned.starts_on, ends_on: planned.ends_on } : null;
  // Löpande bräden rensas från Klart vid midnatt (din tidszon): det som blev klart före i dag syns inte längre
  const tz = await getTimeZone();
  const startOfToday = Date.parse(dayRangeUtc(todayInTz(tz), tz).from);

  // Brädet = den startade sprinten. Löpande projekt visar allt utom backloggen, och klart försvinner vid midnatt.
  // Ett sprintprojekt utan startad sprint har ett tomt bräde: förberedda sprintar och backloggen syns under Backlog.
  const boardTasks = (tasks ?? []).filter((t) => {
    if (continuous.has(t.project_id)) {
      if (t.in_backlog) return false;
      if ((t.sprints as unknown as { status: string } | null)?.status === "closed") return false;
      return !(t.status === "done" && t.completed_at && Date.parse(t.completed_at) < startOfToday);
    }
    if (projectsInSprint.has(t.project_id)) return t.sprint_id != null && activeIds.has(t.sprint_id);
    return false;
  });

  const visibleTasks = includeClosedSprints ? (tasks ?? []) : boardTasks;

  // Registrerad tid per ärende (summor för alla personer) och deluppgifter – samtidigt
  const timeByTask = new Map<string, number>();
  const subsByTask = new Map<string, BoardCard["subtasks"]>();
  const commentsByTask = new Map<string, number>();
  if (visibleTasks.length) {
    const ids = visibleTasks.map((t) => t.id);
    const [{ data: totals, error: timeError }, { data: subRows }, { data: commentRows }] = await Promise.all([
      fetchIn(ids, (chunk) => supabase.rpc("task_time_totals", { task_ids: chunk }), 500),
      fetchIn(ids, (chunk) => supabase.from("tasks").select("id, parent_id, status, estimate_hours").in("parent_id", chunk)),
      fetchIn(ids, (chunk) => supabase.from("task_comments").select("task_id").in("task_id", chunk)),
    ]);
    for (const row of commentRows ?? []) commentsByTask.set(row.task_id, (commentsByTask.get(row.task_id) ?? 0) + 1);
    if (timeError) console.error("task_time_totals:", timeError.message);
    for (const row of (totals ?? []) as { task_id: string; hours: number | string }[]) timeByTask.set(row.task_id, Number(row.hours));
    for (const sub of subRows ?? []) {
      const agg = subsByTask.get(sub.parent_id!) ?? { total: 0, done: 0, hours: 0 };
      agg.total += 1;
      if (sub.status === "done") agg.done += 1;
      agg.hours += Number(sub.estimate_hours ?? 0);
      subsByTask.set(sub.parent_id!, agg);
    }
    // Registrerad tid på deluppgifterna – räknas in i ärendets "timmar kvar"
    const subIds = (subRows ?? []).map((s) => s.id);
    if (subIds.length) {
      const parentOf = new Map((subRows ?? []).map((s) => [s.id, s.parent_id!]));
      const { data: subTotals } = await fetchIn(subIds, (chunk) => supabase.rpc("task_time_totals", { task_ids: chunk }), 500);
      for (const row of (subTotals ?? []) as { task_id: string; hours: number | string }[]) {
        const agg = subsByTask.get(parentOf.get(row.task_id)!);
        if (agg) agg.spent = (agg.spent ?? 0) + Number(row.hours);
      }
    }
  }

  const cards: BoardCard[] = visibleTasks.map((t) => ({
    id: t.id,
    key: taskKey(codeByProject[t.project_id], t.number, t.jira_issue_key),
    title: t.title,
    project_id: t.project_id,
    board_column_id: t.board_column_id,
    sort_order: t.sort_order,
    list_order: t.list_order ?? t.number ?? null,
    in_backlog: Boolean(t.in_backlog),
    status: t.status,
    source: t.source,
    estimate_hours: t.estimate_hours,
    due_date: t.due_date,
    assignee_id: t.assignee_id,
    assignee_name: nameOf(t.profiles),
    epic_id: t.epic_id,
    epic_name: (t.epics as unknown as { name: string } | null)?.name ?? null,
    assignee_seen_at:
      (t.task_reads as { user_id: string; seen_at: string }[] | null)?.find((r) => r.user_id === t.assignee_id)?.seen_at ?? null,
    time_spent: timeByTask.get(t.id) ?? 0,
    sprint_id: t.sprint_id,
    priority: (t.priority === "urgent" ? "high" : (t.priority ?? "medium")) as BoardCard["priority"],
    ai_generated: Boolean(t.ai_generated),
    estimate_by_ai: Boolean(t.estimate_by_ai),
    subtasks: subsByTask.get(t.id) ?? { total: 0, done: 0, hours: 0 },
    created_at: t.created_at,
    comment_count: commentsByTask.get(t.id) ?? 0,
    support: supportInfoFromRow(t),
  }));

  return { columns: sorted, cards, epics, activeSprint, plannedSprint, sprintCount: projectId ? sprints.filter((sp) => sp.project_id === projectId).length : 0, onBoardIds: boardTasks.map((t) => t.id) };
}

// ---------------------------------------------------------------------
// Exempeldata som visas innan Supabase är kopplat
// ---------------------------------------------------------------------
const DEMO_COLUMNS = [
  { name: "Att göra", task_status: "todo" },
  { name: "Pågår", task_status: "in_progress" },
  { name: "Granskning", task_status: "in_progress" },
  { name: "Klart", task_status: "done" },
] as const;

type DemoTask = ProjectTask & {
  column: number;
  /** Löpande kund: ligger i backloggen */
  backlog?: boolean;
  estimate_hours?: number;
  priority?: BoardCard["priority"];
  epic?: string;
  spent?: number;
  subs?: [done: number, total: number];
  comments?: number;
  sprint?: boolean;
  /** Timmar sedan tilldelad person senast öppnade ärendet (visas som "sedd av") */
  seenHoursAgo?: number;
  /** Estimatet kom från Claude */
  aiEstimate?: boolean;
};

function demoProject(
  id: string,
  name: string,
  code: string,
  tasks: Omit<DemoTask, "id" | "key" | "status">[],
  extra: { status?: "aktivt" | "pausat"; epics?: [name: string, color: string][]; mode?: "sprint" | "continuous"; rate?: number | null; budget?: number | null } = {},
) {
  const list = tasks.map((t, i) => ({
    ...t,
    id: `${id}-${i + 1}`,
    key: `${code}-${i + 1}`,
    status: DEMO_COLUMNS[t.column].task_status as Task["status"],
  }));
  return {
    id,
    name,
    code,
    status: (extra.status ?? "aktivt") as "aktivt" | "pausat",
    mode: extra.mode ?? ("sprint" as const),
    rate: extra.rate === undefined ? 1100 : extra.rate,
    budget: extra.budget ?? null,
    epics: (extra.epics ?? []).map(([n, color], i): Epic => ({ id: `${id}-epic${i}`, project_id: id, name: n, color })),
    task_count: list.length,
    open_count: list.filter((t) => t.status !== "done").length,
    tasks: list,
  };
}

const t = (title: string, column: number, extra: Partial<DemoTask> = {}) => ({
  title,
  column,
  assignee_name: null,
  due_date: null,
  ...extra,
});

const DEMO_SPRINT: Sprint = { id: "demo-sprint", name: "Sprint 12", starts_on: "2026-12-01", ends_on: "2026-12-14" };

const DEMO_PROJECTS = [
  demoProject("internt", "Internt", "INT", [
    t("Uppdatera personalhandboken", 0, { assignee_name: "Anna Berg", estimate_hours: 3, epic: "Företagskultur" }),
    t("Kolla över supportflödet", 0, { assignee_name: "Erik Lund", estimate_hours: 2, priority: "high", epic: "Drift" }),
    t("Boka julbordet", 0, { assignee_name: "Maja Ek", due_date: "2026-12-12", estimate_hours: 1, epic: "Företagskultur" }),
    t("Säljarbete Q1", 1, { assignee_name: "Sara Holm", estimate_hours: 12, spent: 4.5, subs: [1, 3], epic: "Försäljning" }),
    t("Uppföljning av årsmålen", 2, { assignee_name: "Omar Khan", estimate_hours: 4, spent: 3, comments: 2, epic: "Försäljning" }),
    t("Byta kontorsrouter", 3, { assignee_name: "Erik Lund", estimate_hours: 1, spent: 1.5, epic: "Drift" }),
    t("Skapa fakturor november", 3, { assignee_name: "Sara Holm", estimate_hours: 3, spent: 2.5, epic: "Drift" }),
    t("Ny introduktion för nyanställda", 0, { estimate_hours: 6, epic: "Företagskultur", backlog: true }),
    t("Byta bokföringssystem", 0, { estimate_hours: 16, epic: "Drift", backlog: true }),
  ], { mode: "continuous", rate: null, epics: [["Företagskultur", "violet"], ["Drift", "blue"], ["Försäljning", "green"]] }),
  demoProject("webb", "Kund AB", "WEB", [
    t("Förbered kundgenomgång", 0, { due_date: "2026-12-11", assignee_name: "Omar Khan", priority: "high", estimate_hours: 2, sprint: true }),
    t("Formulär för offertförfrågan", 0, { assignee_name: "Erik Lund", estimate_hours: 6, aiEstimate: true, epic: "Konvertering", sprint: true }),
    t("Startsida – wireframes", 1, { assignee_name: "Anna Berg", estimate_hours: 8, spent: 5, subs: [2, 4], comments: 3, priority: "high", epic: "Design", sprint: true, seenHoursAgo: 2 }),
    t("Responsiv navigation", 1, { assignee_name: "Erik Lund", estimate_hours: 10, spent: 6.5, subs: [1, 2], epic: "Utveckling", sprint: true }),
    t("Film: uppdateringar", 2, { assignee_name: "Erik Lund", estimate_hours: 2, spent: 2, comments: 1, epic: "Innehåll", sprint: true }),
    t("Bildformat i hero", 2, { assignee_name: "Anna Berg", estimate_hours: 3, spent: 2.5, epic: "Design", sprint: true }),
    t("Byta server", 3, { assignee_name: "Erik Lund", estimate_hours: 5, spent: 5.5, epic: "Utveckling", sprint: true }),
    t("Sitemap och 301-omdirigeringar", 3, { assignee_name: "Sara Holm", estimate_hours: 4, spent: 3, epic: "Utveckling", sprint: true }),
    t("Tillgänglighetsgranskning", 0, { estimate_hours: 6, priority: "low", epic: "Design" }),
    t("Cookiebanner enligt GDPR", 0, { estimate_hours: 3, aiEstimate: true, priority: "low", epic: "Utveckling" }),
  ], { epics: [["Design", "violet"], ["Utveckling", "blue"], ["Innehåll", "orange"], ["Konvertering", "green"]], budget: 180000 }),
  demoProject("app", "Fjällstugan", "APP", [
    t("Onboarding-flöde i Figma", 3, { assignee_name: "Anna Berg", estimate_hours: 12, spent: 11, comments: 4, epic: "Design", sprint: true }),
    t("Bokningskalender", 1, { assignee_name: "Erik Lund", estimate_hours: 20, spent: 9, subs: [2, 5], priority: "high", epic: "Utveckling", sprint: true, seenHoursAgo: 20 }),
    t("Pushnotiser vid bokning", 0, { assignee_name: "Erik Lund", estimate_hours: 8, epic: "Utveckling", sprint: true }),
    t("Betalning med Swish", 2, { assignee_name: "Omar Khan", estimate_hours: 10, spent: 8, comments: 2, priority: "high", epic: "Utveckling", sprint: true }),
    t("Texter till apphandlarna", 0, { assignee_name: "Maja Ek", estimate_hours: 3, due_date: "2026-12-18", epic: "Innehåll", sprint: true }),
    t("Användartester med 5 gäster", 0, { estimate_hours: 6, epic: "Design" }),
  ], { epics: [["Design", "violet"], ["Utveckling", "blue"], ["Innehåll", "orange"]] }),
  demoProject("bank", "Nordbanken", "NOR", [
    t("Sökfunktion över dokument", 1, { assignee_name: "Sara Holm", estimate_hours: 16, spent: 7, subs: [1, 3], epic: "Sök" }),
    t("Behörighetsmodell", 2, { assignee_name: "Omar Khan", estimate_hours: 8, spent: 7.5, comments: 5, priority: "high", epic: "Säkerhet" }),
    t("Migrera gamla nyheter", 0, { assignee_name: "Maja Ek", estimate_hours: 14, epic: "Innehåll" }),
    t("Penetrationstest – åtgärdslista", 0, { assignee_name: "Erik Lund", estimate_hours: 6, due_date: "2026-12-16", priority: "high", epic: "Säkerhet" }),
    t("Startsida för chefer", 3, { assignee_name: "Anna Berg", estimate_hours: 9, spent: 10, epic: "Innehåll" }),
  ], { epics: [["Sök", "blue"], ["Säkerhet", "red"], ["Innehåll", "orange"]] }),
  demoProject("brand", "Lindgrens", "LIN", [
    t("Logotypförslag, runda 2", 1, { assignee_name: "Anna Berg", estimate_hours: 10, spent: 6, comments: 3, priority: "high" }),
    t("Färgpalett och typsnitt", 3, { assignee_name: "Anna Berg", estimate_hours: 6, spent: 6 }),
    t("Grafisk profil – PDF", 0, { assignee_name: "Maja Ek", estimate_hours: 8 }),
    t("Mallar för sociala medier", 0, { estimate_hours: 5, priority: "low" }),
  ], { epics: [] }),
  demoProject("arkiv", "Strandhotellet", "STR", [
    t("Arkivera bilder", 3, { assignee_name: "Maja Ek", estimate_hours: 2, spent: 2 }),
    t("Stänga ner domänen", 0, { estimate_hours: 1 }),
  ], { status: "pausat", mode: "continuous", rate: null }),
];

function demoBoardView(projectId: string | null, list = false): BoardView {
  const projects = DEMO_PROJECTS.filter((p) => !projectId || p.id === projectId);
  const columns: BoardColumn[] = DEMO_COLUMNS.map((c, i) => ({
    key: c.name.toLowerCase(),
    name: c.name,
    task_status: c.task_status,
    byProject: Object.fromEntries(projects.map((p) => [p.id, `${p.id}-col${i}`])),
  }));
  const cards: BoardCard[] = projects.flatMap((p) =>
    p.tasks.map((task, i) => {
      const epic = p.epics.find((e) => e.name === task.epic);
      return {
        id: task.id,
        key: task.key,
        title: task.title,
        project_id: p.id,
        board_column_id: `${p.id}-col${task.column}`,
        sort_order: i,
        list_order: i + 1,
        in_backlog: Boolean(task.backlog) && p.mode === "continuous",
        status: task.status,
        source: "manual" as const,
        estimate_hours: task.estimate_hours ?? null,
        due_date: task.due_date,
        assignee_id: DEMO_PEOPLE.find((person) => person.full_name === task.assignee_name)?.id ?? null,
        assignee_name: task.assignee_name,
        epic_id: epic?.id ?? null,
        epic_name: epic?.name ?? null,
        assignee_seen_at: task.seenHoursAgo != null ? new Date(Date.now() - task.seenHoursAgo * 3600 * 1000).toISOString() : null,
        time_spent: task.spent ?? 0,
        sprint_id: task.sprint && p.mode === "sprint" ? DEMO_SPRINT.id : null,
        priority: task.priority ?? ("medium" as const),
        ai_generated: false,
        estimate_by_ai: Boolean(task.aiEstimate),
        subtasks: task.subs ? { total: task.subs[1], done: task.subs[0], hours: task.subs[1] } : { total: 0, done: 0, hours: 0 },
        created_at: `2026-11-${String(10 + i).padStart(2, "0")}T09:00:00Z`,
        comment_count: task.comments ?? 0,
      };
    }),
  );
  // Öppna supportärenden ligger på brädet precis som i riktiga projekt
  for (const p of projects) {
    for (const s of demoSupportCards(p.id)) if (s.status !== "done") cards.unshift({ ...s, sprint_id: p.mode === "sprint" ? DEMO_SPRINT.id : null });
  }
  // Brädet visar inte backloggen (projektets lista visar allt)
  if (!list) cards.splice(0, cards.length, ...cards.filter((c) => !c.in_backlog));
  const single = projectId ? projects[0] : null;
  const hasSprint = Boolean(single && single.mode === "sprint" && single.tasks.some((x) => x.sprint));
  return {
    columns,
    cards,
    epics: projects.flatMap((p) => p.epics),
    activeSprint: hasSprint ? DEMO_SPRINT : null,
    sprintCount: hasSprint ? 12 : 0,
    onBoardIds: cards.filter((c) => !c.in_backlog).map((c) => c.id),
  };
}

/** Demo: Kund AB och Fjällstugan visas som stjärnmarkerade i sidomenyn. */
const DEMO_STARRED = ["webb", "app"];

/** Projekten du har stjärnmarkerat (för sidomenyn). Pausade syns inte. */
export async function getStarredProjects(): Promise<Pick<ProjectSummary, "id" | "name" | "icon_url">[]> {
  if (!isSupabaseConfigured) {
    return DEMO_PROJECTS.filter((p) => DEMO_STARRED.includes(p.id)).map((p) => ({ id: p.id, name: p.name, icon_url: null }));
  }
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return [];
  const { data } = await supabase
    .from("project_stars")
    .select("projects!inner(id, name, icon_url, status)")
    .eq("user_id", auth.user.id);
  type Row = { projects: { id: string; name: string; icon_url: string | null; status: string } | null };
  return ((data ?? []) as unknown as Row[])
    .map((r) => r.projects)
    .filter((p): p is NonNullable<Row["projects"]> => Boolean(p) && p!.status !== "pausat")
    .map((p) => ({ id: p.id, name: p.name, icon_url: p.icon_url }))
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

/** Har du stjärnmarkerat projektet? */
export async function isProjectStarred(projectId: string): Promise<boolean> {
  if (!isSupabaseConfigured) return DEMO_STARRED.includes(projectId);
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return false;
  const { data } = await supabase.from("project_stars").select("project_id").eq("user_id", auth.user.id).eq("project_id", projectId).maybeSingle();
  return Boolean(data);
}
