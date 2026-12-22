import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchIn } from "@/lib/supabase/fetchAll";
import type { BoardCard, Priority, StatusColumn, Task } from "@/lib/types";

/**
 * Ärendekortet: vad som hämtas och hur det blir ett kort. Används av kundens bräde och listor och av Mitt arbete.
 * Beskrivningen är inte med: den kan vara lång och behövs först när ärendet öppnas.
 */
export const CARD = `
  id, number, jira_issue_key, title, project_id, board_column_id, sort_order, list_order, in_backlog, status, source,
  estimate_hours, due_date, assignee_id, epic_id, sprint_id, priority, ai_generated, estimate_by_ai, updated_at,
  assignee:profiles!tasks_assignee_id_fkey(full_name),
  epic:epics(name),
  sprint:sprints!tasks_sprint_id_fkey(status),
  reads:task_reads(user_id, seen_at),
  subtasks:tasks!parent_id(id, status, estimate_hours)`;

export type CardRow = Pick<
  BoardCard,
  "id" | "title" | "project_id" | "board_column_id" | "sort_order" | "list_order" | "status" | "source" | "estimate_hours" | "due_date" | "assignee_id" | "epic_id" | "sprint_id"
> & {
  number: number | null;
  jira_issue_key: string | null;
  in_backlog: boolean;
  priority: Priority | "urgent";
  ai_generated: boolean;
  estimate_by_ai: boolean;
  updated_at: string;
  assignee: { full_name: string | null } | null;
  epic: { name: string } | null;
  sprint: { status: string } | null;
  reads: { user_id: string; seen_at: string }[];
  subtasks: { id: string; status: Task["status"]; estimate_hours: number | null }[];
};

/** "HIL-3", eller Jira-nyckeln om ärendet kommer därifrån. */
export const taskKey = (t: { number: number | null; jira_issue_key: string | null }, code: string | null | undefined) =>
  t.jira_issue_key ?? (code && t.number ? `${code}-${t.number}` : null);

/** `hours` = godkänd tid, från timeTotals. */
export function toCard(t: CardRow, code: string | null | undefined, hours: Map<string, number>): BoardCard {
  const sum = (value: (s: CardRow["subtasks"][number]) => number) => t.subtasks.reduce((total, s) => total + value(s), 0);
  return {
    id: t.id,
    key: taskKey(t, code),
    title: t.title,
    project_id: t.project_id,
    board_column_id: t.board_column_id,
    sort_order: t.sort_order,
    list_order: t.list_order ?? t.number,
    status: t.status,
    source: t.source,
    estimate_hours: t.estimate_hours,
    due_date: t.due_date,
    assignee_id: t.assignee_id,
    assignee_name: t.assignee?.full_name ?? null,
    epic_id: t.epic_id,
    epic_name: t.epic?.name ?? null,
    assignee_seen_at: t.reads.find((r) => r.user_id === t.assignee_id)?.seen_at ?? null,
    time_spent: hours.get(t.id) ?? 0,
    sprint_id: t.sprint_id,
    priority: t.priority === "urgent" ? "high" : t.priority,
    ai_generated: t.ai_generated,
    estimate_by_ai: t.estimate_by_ai,
    updated_at: t.updated_at,
    subtasks: {
      total: t.subtasks.length,
      done: t.subtasks.filter((s) => s.status === "done").length,
      hours: sum((s) => Number(s.estimate_hours ?? 0)),
      spent: sum((s) => hours.get(s.id) ?? 0),
    },
  };
}

/** Ligger ärendet på brädet? Med sprintar: det som är i den startade sprinten. Löpande arbete: allt utom backloggen. */
export const isOnBoard = (t: Pick<CardRow, "sprint" | "in_backlog">, workMode: string | null | undefined) =>
  workMode === "continuous" ? !t.in_backlog && t.sprint?.status !== "closed" : t.sprint?.status === "active";

/** Godkänd tid i timmar, alla personer, för ärendena och deras deluppgifter. De som saknar tid är inte med. */
export async function timeTotals(supabase: SupabaseClient, tasks: Pick<CardRow, "id" | "subtasks">[]): Promise<Map<string, number>> {
  const ids = [...new Set(tasks.flatMap((t) => [t.id, ...t.subtasks.map((s) => s.id)]))];
  const { data, error } = await fetchIn(ids, (chunk) => supabase.rpc("task_time_totals", { task_ids: chunk }), 500);
  if (error) console.error("task_time_totals:", error.message);
  return new Map((data as { task_id: string; hours: number | string }[]).map((r) => [r.task_id, Number(r.hours)]));
}

export type BoardRow = { board_columns: (StatusColumn & { position: number })[] };

/** Kolumnerna på kundens bräde, i ordning. */
export const columnsOf = (boards: BoardRow[] = []): StatusColumn[] =>
  boards
    .flatMap((b) => b.board_columns)
    .sort((a, b) => a.position - b.position)
    .map(({ id, name, task_status }) => ({ id, name, task_status }));
