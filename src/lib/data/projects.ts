import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { DEMO_PEOPLE } from "./people";
import type { BoardCard, BoardColumn, BoardView, Epic, Project, ProjectSummary, ProjectTask, Sprint, Task } from "@/lib/types";

const ASSIGNEE = "profiles!tasks_assignee_id_fkey(full_name)";

const taskKey = (code: string | null | undefined, number: number | null, jiraKey?: string | null) =>
  jiraKey ?? (code && number ? `${code}-${number}` : null);

const nameOf = (profiles: unknown) => (profiles as { full_name: string | null } | null)?.full_name ?? null;

/** Alla projekt med antal tasks. */
export async function getProjects(): Promise<ProjectSummary[]> {
  if (!isSupabaseConfigured) return DEMO_PROJECTS.map((p) => ({ id: p.id, name: p.name, code: p.code, status: p.status, task_count: p.task_count, open_count: p.open_count }));

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, code, status, tasks(status)")
    .order("name", { ascending: true });

  if (error) {
    console.error("getProjects:", error.message);
    return [];
  }
  return data.map(({ tasks, ...p }) => {
    const list = (tasks ?? []) as { status: Task["status"] }[];
    return {
      ...(p as Omit<ProjectSummary, "task_count" | "open_count">),
      task_count: list.length,
      open_count: list.filter((t) => t.status !== "done").length,
    };
  });
}

/** Ett projekt (namn, nyckel, antal tasks). Tasks hämtas med getBoardView(projektId). */
export async function getProject(id: string): Promise<Project | null> {
  if (!isSupabaseConfigured) {
    const p = DEMO_PROJECTS.find((d) => d.id === id);
    return p ? { id: p.id, name: p.name, code: p.code, status: p.status, task_count: p.task_count, open_count: p.open_count } : null;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("*, tasks(status)")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("getProject:", error.message);
    return null;
  }
  const { tasks, id: pid, name, code, status, billable } = data as Record<string, unknown>;
  const list = (tasks ?? []) as { status: Task["status"] }[];
  return {
    ...({ id: pid, name, code, status } as Omit<ProjectSummary, "task_count" | "open_count">),
    billable: billable !== false,
    task_count: list.length,
    open_count: list.filter((t) => t.status !== "done").length,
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
  if (!isSupabaseConfigured) return demoBoardView(projectId);

  const supabase = await createClient();
  let query = supabase
    .from("boards")
    .select("id, project_id, projects(code), board_columns(id, name, position, task_status)")
    .order("created_at", { ascending: true });
  if (projectId) query = query.eq("project_id", projectId);

  const { data: boards, error } = await query;
  if (error) {
    console.error("getBoardView:", error.message);
    return { columns: [], cards: [], epics: [], activeSprint: null, sprintCount: 0 };
  }

  const columns = new Map<string, BoardColumn & { position: number }>();
  const codeByProject: Record<string, string | null> = {};
  for (const board of boards) {
    if (!board.project_id) continue;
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
  const [{ data: epicRows }, { data: tasks, error: taskError }, { data: sprintRows }] = await Promise.all([
    projectIds.length
      ? supabase.from("epics").select("id, project_id, name, color").in("project_id", projectIds).order("name")
      : Promise.resolve({ data: [] }),
    realIds.length
      ? supabase
          .from("tasks")
          .select(
            `id, number, title, project_id, board_column_id, sort_order, status, source, jira_issue_key, estimate_hours, due_date, assignee_id, epic_id, sprint_id, priority, ai_generated, sprints(status), epics(name), task_reads(user_id, seen_at), ${ASSIGNEE}`,
          )
          .in("board_column_id", realIds)
          .is("parent_id", null)
          .order("sort_order", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    projectIds.length
      ? supabase.from("sprints").select("id, project_id, name, starts_on, ends_on, status").in("project_id", projectIds)
      : Promise.resolve({ data: [] }),
  ]);
  if (taskError) console.error("getBoardView tasks:", taskError.message);
  const epics = (epicRows ?? []) as Epic[];
  const sprints = (sprintRows ?? []) as (Sprint & { status: string; project_id: string })[];
  const activeIds = new Set(sprints.filter((sp) => sp.status === "active").map((sp) => sp.id));
  const projectsInSprint = new Set(sprints.filter((sp) => sp.status === "active").map((sp) => sp.project_id));
  const active = projectId ? sprints.find((sp) => sp.status === "active" && sp.project_id === projectId) : undefined;
  const activeSprint: Sprint | null = active ? { id: active.id, name: active.name, starts_on: active.starts_on, ends_on: active.ends_on } : null;

  // Brädet = den aktiva sprinten. Projekt utan aktiv sprint visar allt som inte är arkiverat.
  const visibleTasks = (tasks ?? []).filter((t) => {
    if (includeClosedSprints) return true;
    if (projectsInSprint.has(t.project_id)) return t.sprint_id != null && activeIds.has(t.sprint_id);
    return (t.sprints as unknown as { status: string } | null)?.status !== "closed";
  });

  // Registrerad tid per ärende (summor för alla personer) och deluppgifter – samtidigt
  const timeByTask = new Map<string, number>();
  const subsByTask = new Map<string, BoardCard["subtasks"]>();
  if (visibleTasks.length) {
    const ids = visibleTasks.map((t) => t.id);
    const [{ data: totals, error: timeError }, { data: subRows }] = await Promise.all([
      supabase.rpc("task_time_totals", { task_ids: ids }),
      supabase.from("tasks").select("parent_id, status, estimate_hours").in("parent_id", ids),
    ]);
    if (timeError) console.error("task_time_totals:", timeError.message);
    for (const row of (totals ?? []) as { task_id: string; hours: number | string }[]) timeByTask.set(row.task_id, Number(row.hours));
    for (const sub of subRows ?? []) {
      const agg = subsByTask.get(sub.parent_id!) ?? { total: 0, done: 0, hours: 0 };
      agg.total += 1;
      if (sub.status === "done") agg.done += 1;
      agg.hours += Number(sub.estimate_hours ?? 0);
      subsByTask.set(sub.parent_id!, agg);
    }
  }

  const cards: BoardCard[] = visibleTasks.map((t) => ({
    id: t.id,
    key: taskKey(codeByProject[t.project_id], t.number, t.jira_issue_key),
    title: t.title,
    project_id: t.project_id,
    board_column_id: t.board_column_id,
    sort_order: t.sort_order,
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
    priority: (t.priority ?? "medium") as BoardCard["priority"],
    ai_generated: Boolean(t.ai_generated),
    subtasks: subsByTask.get(t.id) ?? { total: 0, done: 0, hours: 0 },
  }));

  return { columns: sorted, cards, epics, activeSprint, sprintCount: projectId ? sprints.filter((sp) => sp.project_id === projectId).length : 0 };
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

type DemoTask = ProjectTask & { column: number; estimate_hours?: number };

function demoProject(id: string, name: string, code: string, tasks: Omit<DemoTask, "id" | "key" | "status">[]) {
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
    status: "aktivt" as const,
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

const DEMO_PROJECTS = [
  demoProject("internt", "Internt", "INT", [
    t("Uppdatera personalhandboken", 0, { assignee_name: "Anna Berg", estimate_hours: 3 }),
    t("Kolla över supportflödet", 0, { assignee_name: "Erik Lund" }),
    t("Säljarbete Q1", 1, { assignee_name: "Sara Holm" }),
    t("Skapa fakturor november", 3, { assignee_name: "Sara Holm" }),
  ]),
  demoProject("webb", "Ny webbplats – Kund AB", "WEB", [
    t("Förbered kundgenomgång", 0, { due_date: "2026-12-05" }),
    t("Startsida – wireframes", 1, { assignee_name: "Anna Berg", estimate_hours: 8 }),
    t("Film: uppdateringar", 2, { assignee_name: "Erik Lund", estimate_hours: 2 }),
    t("Byta server", 3),
  ]),
];

function demoBoardView(projectId: string | null): BoardView {
  const projects = DEMO_PROJECTS.filter((p) => !projectId || p.id === projectId);
  const columns: BoardColumn[] = DEMO_COLUMNS.map((c, i) => ({
    key: c.name.toLowerCase(),
    name: c.name,
    task_status: c.task_status,
    byProject: Object.fromEntries(projects.map((p) => [p.id, `${p.id}-col${i}`])),
  }));
  const cards: BoardCard[] = projects.flatMap((p) =>
    p.tasks.map((task, i) => ({
      id: task.id,
      key: task.key,
      title: task.title,
      project_id: p.id,
      board_column_id: `${p.id}-col${task.column}`,
      sort_order: i,
      status: task.status,
      source: "manual" as const,
      estimate_hours: task.estimate_hours ?? null,
      due_date: task.due_date,
      assignee_id: DEMO_PEOPLE.find((person) => person.full_name === task.assignee_name)?.id ?? null,
      assignee_name: task.assignee_name,
      epic_id: null,
      epic_name: null,
      assignee_seen_at: null,
      time_spent: 0,
      sprint_id: null,
      priority: "medium" as const,
      ai_generated: false,
      subtasks: { total: 0, done: 0, hours: 0 },
    })),
  );
  return { columns, cards, epics: [], activeSprint: null, sprintCount: 0 };
}
