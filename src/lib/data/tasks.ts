import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, toISODate } from "@/lib/week";
import type { Task } from "@/lib/types";
import { taskKey } from "@/lib/data/cards";

/** Hämtar den inloggades tasks för en vecka (mån–fre). */
export async function getWeekTasks(weekStart: Date): Promise<Task[]> {
  if (!isSupabaseConfigured) return demoTasks(weekStart);

  const supabase = await createClient();
  const auth = await getAuth();
  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, status, source, scheduled_date, start_at, end_at, is_event, number, jira_issue_key, projects(code)")
    .eq("assignee_id", auth.user?.id ?? "")
    .gte("scheduled_date", toISODate(weekStart))
    .lte("scheduled_date", toISODate(addDays(weekStart, 4)))
    .order("start_at", { ascending: true, nullsFirst: true });

  if (error) {
    console.error("getWeekTasks:", error.message);
    return [];
  }
  return data.map(({ number, jira_issue_key, projects, ...t }) => {
    const code = (projects as unknown as { code: string | null } | null)?.code;
    return { ...t, key: taskKey({ number, jira_issue_key }, code) } as Task;
  });
}

/** Exempeldata som visas innan Supabase är kopplat. */
function demoTasks(weekStart: Date): Task[] {
  const at = (day: number, h: number) => {
    const d = addDays(weekStart, day);
    d.setHours(h, 0, 0, 0);
    return d.toISOString();
  };
  const t = (id: number, title: string, day: number, extra: Partial<Task> = {}): Task => ({
    id: String(id),
    title,
    status: "todo",
    source: "manual",
    scheduled_date: toISODate(addDays(weekStart, day)),
    start_at: null,
    end_at: null,
    is_event: false,
    ...extra,
  });
  return [
    t(1, "Prio 1 på kundprojekt denna vecka", 0, { status: "done" }),
    t(2, "Måndagsmöte", 0, { status: "done", is_event: true, source: "calendar", start_at: at(0, 9), end_at: at(0, 10) }),
    t(3, "Workshop: vision till strategi", 0, { status: "done", is_event: true, source: "calendar", start_at: at(0, 12), end_at: at(0, 15) }),
    t(4, "Prepp fakturering", 1, { status: "done", start_at: at(1, 10), end_at: at(1, 11) }),
    t(5, "Skapa fakturor", 1, { start_at: at(1, 13), end_at: at(1, 16) }),
    t(6, "Skicka personalhandbok", 2),
    t(7, "Film: uppdateringar", 2, { source: "jira" }),
    t(8, "Gå igenom kunder som ska byta server", 2, { start_at: at(2, 10), end_at: at(2, 11) }),
    t(9, "Sprintmöte", 2, { is_event: true, source: "calendar", start_at: at(2, 11), end_at: at(2, 12) }),
    t(10, "Uppföljning byråmöte", 3, { source: "gmail" }),
    t(11, "Säljarbete", 3, { start_at: at(3, 10), end_at: at(3, 12) }),
    t(12, "Planering av nästa vecka", 3, { start_at: at(3, 14), end_at: at(3, 15) }),
    t(13, "Kolla över supportflödet i Jira", 4, { source: "jira" }),
    t(14, "Kundgenomgång", 4, { is_event: true, source: "calendar", start_at: at(4, 15), end_at: at(4, 16) }),
  ];
}
