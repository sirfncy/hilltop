import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Board, BoardCard, BoardColumn, BoardSummary } from "@/lib/types";

/** Alla bräden man har tillgång till (för väljaren överst). */
export async function getBoards(): Promise<BoardSummary[]> {
  if (!isSupabaseConfigured) return [{ id: DEMO_BOARD.id, name: DEMO_BOARD.name, project_name: DEMO_BOARD.project_name }];

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("boards")
    .select("id, name, projects(name)")
    .order("created_at", { ascending: true });

  if (error) {
    console.error("getBoards:", error.message);
    return [];
  }
  return data.map((b) => ({
    id: b.id,
    name: b.name,
    project_name: (b.projects as unknown as { name: string } | null)?.name ?? null,
  }));
}

/** Ett bräde med kolumner och kort. */
export async function getBoard(id: string): Promise<Board | null> {
  if (!isSupabaseConfigured) return id === DEMO_BOARD.id ? DEMO_BOARD : null;

  const supabase = await createClient();
  const { data: board, error } = await supabase
    .from("boards")
    .select("id, name, projects(name), board_columns(id, name, position, task_status)")
    .eq("id", id)
    .single();

  if (error || !board) {
    if (error) console.error("getBoard:", error.message);
    return null;
  }

  const columns = (board.board_columns as BoardColumn[]).sort((a, b) => a.position - b.position);
  const { data: tasks, error: taskError } = await supabase
    .from("tasks")
    .select(
      "id, title, board_column_id, sort_order, status, source, jira_issue_key, estimate_hours, due_date, profiles!tasks_assignee_id_fkey(full_name)",
    )
    .in(
      "board_column_id",
      columns.map((c) => c.id),
    )
    .order("sort_order", { ascending: true });

  if (taskError) console.error("getBoard tasks:", taskError.message);

  const cards: BoardCard[] = (tasks ?? []).map(({ profiles, ...t }) => ({
    ...(t as Omit<BoardCard, "assignee_name">),
    assignee_name: (profiles as unknown as { full_name: string | null } | null)?.full_name ?? null,
  }));

  return {
    id: board.id,
    name: board.name,
    project_name: (board.projects as unknown as { name: string } | null)?.name ?? null,
    columns,
    cards,
  };
}

/** Exempeldata som visas innan Supabase är kopplat. */
const DEMO_BOARD: Board = (() => {
  const columns: BoardColumn[] = [
    { id: "c1", name: "Att göra", position: 0, task_status: "todo" },
    { id: "c2", name: "Pågår", position: 1, task_status: "in_progress" },
    { id: "c3", name: "Granskning", position: 2, task_status: "in_progress" },
    { id: "c4", name: "Klart", position: 3, task_status: "done" },
  ];
  let n = 0;
  const card = (col: string, title: string, extra: Partial<BoardCard> = {}): BoardCard => ({
    id: `demo-${++n}`,
    title,
    board_column_id: col,
    sort_order: n,
    status: columns.find((c) => c.id === col)!.task_status!,
    source: "manual",
    jira_issue_key: null,
    estimate_hours: null,
    due_date: null,
    assignee_name: null,
    ...extra,
  });
  return {
    id: "demo",
    name: "Internt",
    project_name: "Internt",
    columns,
    cards: [
      card("c1", "Uppdatera personalhandboken", { assignee_name: "Anna Berg", estimate_hours: 3 }),
      card("c1", "Kolla över supportflödet", { source: "jira", jira_issue_key: "INT-42", assignee_name: "Erik Lund" }),
      card("c1", "Förbered kundgenomgång", { due_date: "2026-12-05" }),
      card("c2", "Ny startsida – wireframes", { source: "jira", jira_issue_key: "INT-38", assignee_name: "Anna Berg", estimate_hours: 8 }),
      card("c2", "Säljarbete Q1", { assignee_name: "Sara Holm" }),
      card("c3", "Film: uppdateringar", { source: "jira", jira_issue_key: "INT-35", assignee_name: "Erik Lund", estimate_hours: 2 }),
      card("c4", "Skapa fakturor november", { assignee_name: "Sara Holm" }),
      card("c4", "Byta server för tre kunder", { source: "jira", jira_issue_key: "INT-31" }),
    ],
  };
})();
