import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { DEMO_PEOPLE } from "./people";
import type { BoardCard, BoardColumn, BoardView, Epic, Project, ProjectSummary, ProjectTask, Sprint, Task } from "@/lib/types";

const ASSIGNEE = "profiles!tasks_assignee_id_fkey(full_name)";

const taskKey = (code: string | null | undefined, number: number | null, jiraKey?: string | null) =>
  jiraKey ?? (code && number ? `${code}-${number}` : null);

const nameOf = (profiles: unknown) => (profiles as { full_name: string | null } | null)?.full_name ?? null;

/**
 * Alla projekt med antal tasks. Pausade projekt syns ingenstans utom i projektlistan
 * (includePaused), där de är tydligt markerade.
 */
export async function getProjects({ includePaused = false }: { includePaused?: boolean } = {}): Promise<ProjectSummary[]> {
  if (!isSupabaseConfigured) {
    return DEMO_PROJECTS.filter((p) => includePaused || (p.status as ProjectSummary["status"]) !== "pausat").map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      status: p.status,
      task_count: p.task_count,
      open_count: p.open_count,
      members: DEMO_PEOPLE.map((x) => ({ name: x.full_name, avatar_url: null })),
    }));
  }

  const supabase = await createClient();
  let query = supabase.from("projects").select("id, name, code, status, icon_url, tasks(status), project_members(profiles(full_name, email, avatar_url, active))").order("name", { ascending: true });
  if (!includePaused) query = query.neq("status", "pausat");
  const { data, error } = await query;

  if (error) {
    console.error("getProjects:", error.message);
    return [];
  }
  return data.map(({ tasks, project_members, ...p }) => {
    const list = (tasks ?? []) as { status: Task["status"] }[];
    type M = { profiles: { full_name: string | null; email: string | null; avatar_url: string | null; active: boolean } | null };
    const members = ((project_members ?? []) as unknown as M[])
      .map((m) => m.profiles)
      .filter((x): x is NonNullable<M["profiles"]> => Boolean(x) && x!.active)
      .map((x) => ({ name: x.full_name ?? x.email, avatar_url: x.avatar_url }))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "sv"));
    return {
      ...(p as Omit<ProjectSummary, "task_count" | "open_count">),
      members,
      task_count: list.length,
      open_count: list.filter((t) => t.status !== "done").length,
    };
  });
}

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
          task_count: p.task_count,
          open_count: p.open_count,
          billable: p.id !== "internt",
          owner_id: null,
          project_manager_id: null,
          work_mode: "sprint",
          drive_folder_id: null,
          drive_folder_name: null,
          hourly_rate: p.id !== "internt" ? 1100 : null,
        }
      : null;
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
  const row = data as Record<string, unknown>;
  const list = (row.tasks ?? []) as { status: Task["status"] }[];
  return {
    id: row.id as string,
    name: row.name as string,
    code: (row.code as string | null) ?? null,
    icon_url: (row.icon_url as string | null) ?? null,
    status: row.status as ProjectSummary["status"],
    billable: row.billable !== false,
    owner_id: (row.owner_id as string | null) ?? null,
    project_manager_id: (row.project_manager_id as string | null) ?? null,
    work_mode: row.work_mode === "continuous" ? "continuous" : "sprint",
    drive_folder_id: (row.drive_folder_id as string | null) ?? null,
    drive_folder_name: (row.drive_folder_name as string | null) ?? null,
    hourly_rate: row.hourly_rate == null ? null : Number(row.hourly_rate),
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
    .select("id, project_id, projects!inner(code, status, work_mode), board_columns(id, name, position, task_status)")
    .order("created_at", { ascending: true });
  if (projectId) query = query.eq("project_id", projectId);
  else query = query.neq("projects.status", "pausat"); // pausade projekt syns inte på "Alla projekt"

  const { data: boards, error } = await query;
  if (error) {
    console.error("getBoardView:", error.message);
    return { columns: [], cards: [], epics: [], activeSprint: null, sprintCount: 0 };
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
  const [{ data: epicRows }, { data: tasks, error: taskError }, { data: sprintRows }] = await Promise.all([
    projectIds.length
      ? supabase.from("epics").select("id, project_id, name, color").in("project_id", projectIds).order("name")
      : Promise.resolve({ data: [] }),
    realIds.length
      ? supabase
          .from("tasks")
          .select(
            // "*" så att sidan fungerar även innan nya kolumner (t.ex. list_order) finns
            `*, sprints(status), epics(name), task_reads(user_id, seen_at), ${ASSIGNEE}`,
          )
          .in("board_column_id", realIds)
          .is("parent_id", null)
          .order("sort_order", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
    projectIds.length
      ? supabase.from("sprints").select("id, project_id, name, starts_on, ends_on, status").in("project_id", projectIds).order("starts_on", { ascending: true, nullsFirst: false })
      : Promise.resolve({ data: [] }),
  ]);
  if (taskError) console.error("getBoardView tasks:", taskError.message);
  const epics = (epicRows ?? []) as Epic[];
  const sprints = (sprintRows ?? []) as (Sprint & { status: string; project_id: string })[];
  const activeIds = new Set(sprints.filter((sp) => sp.status === "active").map((sp) => sp.id));
  const projectsInSprint = new Set(sprints.filter((sp) => sp.status === "active").map((sp) => sp.project_id));
  const active = projectId ? sprints.find((sp) => sp.status === "active" && sp.project_id === projectId) : undefined;
  const activeSprint: Sprint | null = active ? { id: active.id, name: active.name, starts_on: active.starts_on, ends_on: active.ends_on } : null;

  // Förberedd sprint som ligger först – visas på brädet tills den startas
  const planned = projectId ? sprints.find((sp) => sp.status === "planned" && sp.project_id === projectId) : undefined;
  const plannedSprint: Sprint | null = planned ? { id: planned.id, name: planned.name, starts_on: planned.starts_on, ends_on: planned.ends_on } : null;
  const firstPlanned = new Map<string, string>();
  for (const sp of sprints) if (sp.status === "planned" && !firstPlanned.has(sp.project_id)) firstPlanned.set(sp.project_id, sp.id);
  const projectsWithSprints = new Set(sprints.map((sp) => sp.project_id));
  const dayAgo = Date.now() - 24 * 3600 * 1000;

  // Brädet = aktiv sprint, annars den förberedda. Löpande projekt visar allt, men klart försvinner efter ett dygn.
  const visibleTasks = (tasks ?? []).filter((t) => {
    if (includeClosedSprints) return true;
    if (continuous.has(t.project_id)) {
      if ((t.sprints as unknown as { status: string } | null)?.status === "closed") return false;
      return !(t.status === "done" && t.completed_at && Date.parse(t.completed_at) < dayAgo);
    }
    if (projectsInSprint.has(t.project_id)) return t.sprint_id != null && activeIds.has(t.sprint_id);
    if (projectsWithSprints.has(t.project_id)) return t.sprint_id != null && t.sprint_id === firstPlanned.get(t.project_id);
    return (t.sprints as unknown as { status: string } | null)?.status !== "closed";
  });

  // Registrerad tid per ärende (summor för alla personer) och deluppgifter – samtidigt
  const timeByTask = new Map<string, number>();
  const subsByTask = new Map<string, BoardCard["subtasks"]>();
  const commentsByTask = new Map<string, number>();
  if (visibleTasks.length) {
    const ids = visibleTasks.map((t) => t.id);
    const [{ data: totals, error: timeError }, { data: subRows }, { data: commentRows }] = await Promise.all([
      supabase.rpc("task_time_totals", { task_ids: ids }),
      supabase.from("tasks").select("parent_id, status, estimate_hours").in("parent_id", ids),
      supabase.from("task_comments").select("task_id").in("task_id", ids),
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
  }

  const cards: BoardCard[] = visibleTasks.map((t) => ({
    id: t.id,
    key: taskKey(codeByProject[t.project_id], t.number, t.jira_issue_key),
    title: t.title,
    project_id: t.project_id,
    board_column_id: t.board_column_id,
    sort_order: t.sort_order,
    list_order: t.list_order ?? t.number ?? null,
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
    subtasks: subsByTask.get(t.id) ?? { total: 0, done: 0, hours: 0 },
    created_at: t.created_at,
    comment_count: commentsByTask.get(t.id) ?? 0,
  }));

  return { columns: sorted, cards, epics, activeSprint, plannedSprint, sprintCount: projectId ? sprints.filter((sp) => sp.project_id === projectId).length : 0 };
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
      list_order: i + 1,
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

/** Projekten du har stjärnmarkerat (för sidomenyn). Pausade syns inte. */
export async function getStarredProjects(): Promise<Pick<ProjectSummary, "id" | "name" | "icon_url">[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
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
  if (!isSupabaseConfigured) return false;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;
  const { data } = await supabase.from("project_stars").select("project_id").eq("user_id", auth.user.id).eq("project_id", projectId).maybeSingle();
  return Boolean(data);
}
