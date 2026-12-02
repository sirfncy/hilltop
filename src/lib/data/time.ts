import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, toISODate } from "@/lib/week";

export type TimeEntry = {
  id: string;
  date: string; // YYYY-MM-DD
  hours: number;
  description: string | null;
  project_name: string | null;
  project_code: string | null;
  task_key: string | null;
  task_title: string | null;
  auto: boolean; // skapad från Veckoplan
  locked: boolean;
};

/** Den inloggades tidrapporter för en vecka (mån–sön). */
export async function getWeekTime(weekStart: Date): Promise<TimeEntry[]> {
  if (!isSupabaseConfigured) return demo(weekStart);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("time_entries")
    .select("id, date, hours, description, source_key, locked, projects(name, code), tasks(number, title)")
    .eq("user_id", auth.user?.id ?? "")
    .gte("date", toISODate(weekStart))
    .lte("date", toISODate(addDays(weekStart, 6)))
    .order("date")
    .order("created_at");
  if (error) {
    console.error("getWeekTime:", error.message);
    return [];
  }
  return data.map((e) => {
    const p = e.projects as unknown as { name: string; code: string | null } | null;
    const t = e.tasks as unknown as { number: number | null; title: string } | null;
    return {
      id: e.id,
      date: e.date,
      hours: Number(e.hours),
      description: e.description,
      project_name: p?.name ?? null,
      project_code: p?.code ?? null,
      task_key: t && p?.code && t.number ? `${p.code}-${t.number}` : null,
      task_title: t?.title ?? null,
      auto: Boolean(e.source_key),
      locked: e.locked,
    };
  });
}

function demo(weekStart: Date): TimeEntry[] {
  const e = (i: number, day: number, hours: number, description: string): TimeEntry => ({
    id: String(i),
    date: toISODate(addDays(weekStart, day)),
    hours,
    description,
    project_name: null,
    project_code: null,
    task_key: null,
    task_title: null,
    auto: true,
    locked: false,
  });
  return [e(1, 0, 1, "Måndagsmöte"), e(2, 0, 3, "Workshop: vision till strategi"), e(3, 1, 1, "Prepp fakturering")];
}

export type ProjectWithTasks = {
  id: string;
  name: string;
  code: string | null;
  tasks: { id: string; key: string | null; title: string; done: boolean }[];
};

/** Projekt med sina ärenden – för att välja vad tiden gäller. */
export async function getProjectsWithTasks(): Promise<ProjectWithTasks[]> {
  if (!isSupabaseConfigured) {
    return [
      { id: "demo-int", name: "Internt", code: "INT", tasks: [] },
      { id: "demo-web", name: "Ny webbplats – Kund AB", code: "WEB", tasks: [] },
    ];
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, code, tasks(id, number, title, status)")
    .order("name");
  if (error) {
    console.error("getProjectsWithTasks:", error.message);
    return [];
  }
  return data.map((p) => ({
    id: p.id,
    name: p.name,
    code: p.code,
    tasks: ((p.tasks ?? []) as { id: string; number: number | null; title: string; status: string }[])
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
      .map((t) => ({
        id: t.id,
        key: p.code && t.number ? `${p.code}-${t.number}` : null,
        title: t.title,
        done: t.status === "done",
      })),
  }));
}
