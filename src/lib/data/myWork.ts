import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getBoardView } from "./projects";
import type { BoardCard, Epic } from "@/lib/types";
import { fetchIn } from "@/lib/supabase/fetchAll";

export type MyWorkCard = BoardCard & {
  project_name: string;
  /** true = ärendet ligger på ett bräde (aktiv sprint / projekt utan sprintar) */
  on_board: boolean;
};

/**
 * Alla aktiva (ej klara) ärenden som ligger på en person, i alla projekt – även pausade.
 * `userId` null = ärenden som ingen är tilldelad (bara huvudärenden, i projekt du ser).
 */
export async function getMyWork(userId: string | null): Promise<{ cards: MyWorkCard[]; epics: Epic[] }> {
  if (!isSupabaseConfigured) {
    // Demoläge: ärenden från demobrädet, några markerade som "senare"
    const view = await getBoardView(null);
    const mine = view.cards.filter((c) => c.status !== "done" && (userId === null ? !c.assignee_id : c.assignee_name === "Anna Berg"));
    const names: Record<string, string> = { internt: "Internt", webb: "Kund AB", app: "Fjällstugan", bank: "Nordbanken", brand: "Lindgrens" };
    return { cards: mine.map((c, i) => ({ ...c, project_name: names[c.project_id] ?? "—", on_board: i % 3 !== 2 })), epics: view.epics };
  }

  const supabase = await createClient();
  const base = supabase
    .from("tasks")
    .select("*, projects(name, code, work_mode), sprints!tasks_sprint_id_fkey(status), epics(name), task_reads(user_id, seen_at), profiles!tasks_assignee_id_fkey(full_name)");
  const [{ data: tasks, error }, { data: sprints }] = await Promise.all([
    (userId ? base.eq("assignee_id", userId) : base.is("assignee_id", null).is("parent_id", null))
      .neq("status", "done")
      .eq("is_event", false)
      .not("project_id", "is", null),
    supabase.from("sprints").select("project_id").eq("status", "active"),
  ]);
  if (error) {
    console.error("getMyWork:", error.message);
    return { cards: [], epics: [] };
  }
  const list = tasks ?? [];
  const projectsInSprint = new Set((sprints ?? []).map((s) => s.project_id));
  const ids = list.map((t) => t.id);
  const projectIds = [...new Set(list.map((t) => t.project_id as string))];

  const [{ data: epicRows }, { data: totals }, { data: subRows }] = await Promise.all([
    projectIds.length ? supabase.from("epics").select("id, project_id, name, color").in("project_id", projectIds).order("name") : Promise.resolve({ data: [] }),
    ids.length ? supabase.rpc("task_time_totals", { task_ids: ids }) : Promise.resolve({ data: [] }),
    fetchIn(ids, (chunk) => supabase.from("tasks").select("parent_id, status, estimate_hours").in("parent_id", chunk)),
  ]);
  const time = new Map(((totals ?? []) as { task_id: string; hours: number | string }[]).map((r) => [r.task_id, Number(r.hours)]));
  const subs = new Map<string, BoardCard["subtasks"]>();
  for (const s of subRows ?? []) {
    const agg = subs.get(s.parent_id!) ?? { total: 0, done: 0, hours: 0 };
    agg.total += 1;
    if (s.status === "done") agg.done += 1;
    agg.hours += Number(s.estimate_hours ?? 0);
    subs.set(s.parent_id!, agg);
  }

  const cards = list.map((t): MyWorkCard => {
    const project = t.projects as unknown as { name: string; code: string | null } | null;
    const sprintStatus = (t.sprints as unknown as { status: string } | null)?.status;
    // Samma regel som brädet: projekt med aktiv sprint visar bara den sprinten, annars allt utom stängda sprintar
    // Löpande kunder: det som ligger i backloggen är inte på brädet
    const continuous = (t.projects as unknown as { work_mode?: string } | null)?.work_mode === "continuous";
    const inScope = continuous
      ? !t.in_backlog && sprintStatus !== "closed"
      : projectsInSprint.has(t.project_id)
        ? sprintStatus === "active"
        : sprintStatus !== "closed";
    return {
      id: t.id,
      key: t.jira_issue_key ?? (project?.code && t.number ? `${project.code}-${t.number}` : null),
      title: t.title,
      project_id: t.project_id,
      project_name: project?.name ?? "—",
      board_column_id: t.board_column_id,
      sort_order: t.sort_order,
      list_order: t.list_order ?? t.number ?? null,
      status: t.status,
      source: t.source,
      estimate_hours: t.estimate_hours,
      due_date: t.due_date,
      assignee_id: t.assignee_id,
      assignee_name: (t.profiles as unknown as { full_name: string | null } | null)?.full_name ?? null,
      epic_id: t.epic_id,
      epic_name: (t.epics as unknown as { name: string } | null)?.name ?? null,
      assignee_seen_at: (t.task_reads as { user_id: string; seen_at: string }[] | null)?.find((r) => r.user_id === t.assignee_id)?.seen_at ?? null,
      time_spent: time.get(t.id) ?? 0,
      sprint_id: t.sprint_id,
      priority: (t.priority === "urgent" ? "high" : (t.priority ?? "medium")) as BoardCard["priority"],
      ai_generated: Boolean(t.ai_generated),
      estimate_by_ai: Boolean(t.estimate_by_ai),
      subtasks: subs.get(t.id) ?? { total: 0, done: 0, hours: 0 },
      on_board: t.board_column_id != null && inScope,
    };
  });
  return { cards, epics: (epicRows ?? []) as Epic[] };
}
