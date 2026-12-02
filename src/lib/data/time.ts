import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, toISODate } from "@/lib/week";
import { getRecentMeetings } from "@/lib/google";
import { featureOn } from "@/lib/integrations";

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
    .eq("status", "approved")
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
      auto: Boolean(e.source_key) && !e.source_key?.startsWith("done:"), // "done:" = från ett klart ärende, visas som vanlig tid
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

export type PendingTime = {
  id: string;
  date: string;
  hours: number;
  description: string | null;
  /** Varifrån förslaget kom */
  origin: "done" | "meeting" | "other";
  project_id: string | null;
  task_id: string | null;
  task_key: string | null;
  task_title: string | null;
  /** Inget estimat fanns – du behöver fylla i tiden */
  needs_hours: boolean;
};

/** Tidsförslag som väntar på ditt godkännande. Hämtar först in nya kalendermöten. */
export async function getPendingTime(): Promise<PendingTime[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return [];
  await importMeetings(supabase, auth.user.id);
  const { data, error } = await supabase
    .from("time_entries")
    .select("id, date, hours, description, source_key, project_id, task_id, projects(code), tasks(number, title)")
    .eq("user_id", auth.user.id)
    .eq("status", "pending")
    .order("date", { ascending: false })
    .limit(50);
  if (error) {
    console.error("getPendingTime:", error.message);
    return [];
  }
  return data.map((e) => {
    const p = e.projects as unknown as { code: string | null } | null;
    const t = e.tasks as unknown as { number: number | null; title: string } | null;
    return {
      id: e.id,
      date: e.date,
      hours: Number(e.hours),
      description: e.description,
      origin: e.source_key?.startsWith("done:") ? "done" : e.source_key?.startsWith("gcal:") ? "meeting" : "other",
      project_id: e.project_id,
      task_id: e.task_id,
      task_key: t && p?.code && t.number ? `${p.code}-${t.number}` : null,
      task_title: t?.title ?? null,
      needs_hours: Number(e.hours) === 0,
    };
  });
}

/** Kalendermöten (du + minst en till) de senaste 14 dagarna blir tidsförslag – en gång per möte. */
async function importMeetings(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  if (!(await featureOn("calendar_time"))) return;
  const now = new Date();
  const meetings = await getRecentMeetings(addDays(now, -14), now);
  if (!meetings.length) return;
  const { error } = await supabase.from("time_entries").upsert(
    meetings.map((m) => ({
      user_id: userId,
      date: m.date,
      hours: m.hours,
      description: m.title,
      status: "pending",
      source_key: `gcal:${m.id}`, // samma nyckel som när du bockar av mötet i veckoplanen
    })),
    { onConflict: "user_id,source_key", ignoreDuplicates: true },
  );
  if (error) console.error("importMeetings:", error.message);
}
