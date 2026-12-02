import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { DEMO_PEOPLE } from "./people";
import type { BoardCard, BoardColumn, BoardView, Epic, Project, ProjectSummary, ProjectTask, Task } from "@/lib/types";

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
    .select("id, name, code, status, tasks(status)")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("getProject:", error.message);
    return null;
  }
  const { tasks, ...project } = data;
  const list = (tasks ?? []) as { status: Task["status"] }[];
  return {
    ...(project as Omit<ProjectSummary, "task_count" | "open_count">),
    task_count: list.length,
    open_count: list.filter((t) => t.status !== "done").length,
  };
}

/**
 * Brädvy för ett projekt, eller för alla projekt (projectId = null).
 * I "alla" slås kolumner med samma namn ihop till en.
 */
export async function getBoardView(projectId: string | null): Promise<BoardView> {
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
    return { columns: [], cards: [], epics: [] };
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
  const { data: epicRows } = projectIds.length
    ? await supabase.from("epics").select("id, project_id, name, color").in("project_id", projectIds).order("name")
    : { data: [] };
  const epics = (epicRows ?? []) as Epic[];
  if (realIds.length === 0) return { columns: sorted, cards: [], epics };

  const { data: tasks, error: taskError } = await supabase
    .from("tasks")
    .select(
      `id, number, title, project_id, board_column_id, sort_order, status, source, jira_issue_key, estimate_hours, due_date, assignee_id, epic_id, epics(name), task_reads(user_id, seen_at), ${ASSIGNEE}`,
    )
    .in("board_column_id", realIds)
    .order("sort_order", { ascending: true });
  if (taskError) console.error("getBoardView tasks:", taskError.message);

  const cards: BoardCard[] = (tasks ?? []).map((t) => ({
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
  }));

  return { columns: sorted, cards, epics };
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
    })),
  );
  return { columns, cards, epics: [] };
}
