"use server";

import { fetchIn } from "@/lib/supabase/fetchAll";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getT } from "@/lib/locale";
import { getCurrentProfile } from "@/lib/auth";

type Result = { error?: string };

function refresh() {
  revalidatePath("/braden");
  revalidatePath("/kunder", "layout");
}

/** Felmeddelanden från databasfunktionerna är på svenska – de översätts som vanlig text. */
const message = (error: { message: string }, fallback: string, tr: (text: string) => string) =>
  /sprint/i.test(error.message) ? tr(error.message) : tr(fallback);

/** Startar en sprint (den valda förberedda, annars den äldsta): alla oavslutade ärenden i projektet läggs i den. */
export async function startSprint(projectId: string, name: string, endsOn: string | null, sprintId?: string): Promise<Result> {
  const tr = await getT();
  if (!name.trim()) return { error: tr("Ge sprinten ett namn.") };
  if (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return { error: tr("Ogiltigt slutdatum.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – sprintar sparas inte.") };
  if ((await getCurrentProfile())?.user_type === "kund") return { error: tr("Kunder kan inte skapa eller ändra sprintar.") };

  const supabase = await createClient();
  const { error } = await supabase.rpc("start_sprint", { p_project: projectId, p_name: name.trim(), p_ends_on: endsOn, ...(sprintId && { p_sprint: sprintId }) });
  if (error) return { error: message(error, "Sprinten kunde inte startas.", tr) };
  refresh();
  return {};
}

/** Stänger sprinten: klart arkiveras, oavslutat ligger kvar på brädet. */
export async function closeSprint(sprintId: string): Promise<Result> {
  if (!isSupabaseConfigured) return {};
  const tr = await getT();
  if ((await getCurrentProfile())?.user_type === "kund") return { error: tr("Kunder kan inte skapa eller ändra sprintar.") };
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_sprint", { p_sprint: sprintId });
  if (error) return { error: message(error, "Sprinten kunde inte stängas.", tr) };
  refresh();
  return {};
}

export type SprintReportTask = {
  id: string;
  key: string | null;
  title: string;
  /** Var ärendet klart när sprinten stängdes? */
  done: boolean;
  /** Estimat inklusive deluppgifter (null = inget estimat) */
  estimate: number | null;
  /** Godkänd registrerad tid inklusive deluppgifter – räknas nu, eftersom tid ofta rapporteras i efterhand */
  spent: number;
  assignee: string | null;
};

export type SprintReport = {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string | null;
  closed_at: string | null;
  /** Sprinten som ofärdiga ärenden flyttades till */
  next_sprint: string | null;
  tasks: SprintReportTask[];
  /** false = sprinten stängdes innan rapporterna fanns: bara det som blev klart är känt */
  complete: boolean;
};

type SnapshotTask = Omit<SprintReportTask, "spent">;

/** Rapport för en stängd sprint: vad som blev klart, vad som flyttades vidare och estimat mot registrerad tid. */
export async function getSprintReport(sprintId: string): Promise<SprintReport | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data: sprint } = await supabase
    .from("sprints")
    .select("id, name, starts_on, ends_on, closed_at, status, report, projects(code)")
    .eq("id", sprintId)
    .maybeSingle();
  if (!sprint || sprint.status !== "closed") return null;

  const snapshot = sprint.report as { tasks?: SnapshotTask[]; next_sprint?: string | null } | null;
  let tasks: SnapshotTask[];
  if (snapshot?.tasks) {
    tasks = snapshot.tasks.map((t) => ({ ...t, estimate: t.estimate == null ? null : Number(t.estimate) }));
  } else {
    // Äldre sprint utan ögonblicksbild: det som ligger kvar i sprinten är det som blev klart
    const code = (sprint.projects as unknown as { code: string | null } | null)?.code ?? null;
    const { data: rows } = await supabase
      .from("tasks")
      .select("id, number, title, status, estimate_hours, jira_issue_key, profiles!tasks_assignee_id_fkey(full_name, email)")
      .eq("sprint_id", sprintId)
      .is("parent_id", null)
      .order("number");
    const ids = (rows ?? []).map((r) => r.id);
    const { data: subs } = ids.length ? await supabase.from("tasks").select("parent_id, estimate_hours").in("parent_id", ids) : { data: [] };
    const subHours = new Map<string, number>();
    for (const s of subs ?? []) subHours.set(s.parent_id!, (subHours.get(s.parent_id!) ?? 0) + Number(s.estimate_hours ?? 0));
    tasks = (rows ?? []).map((r) => {
      const p = r.profiles as unknown as { full_name: string | null; email: string | null } | null;
      const estimate = Number(r.estimate_hours ?? 0) + (subHours.get(r.id) ?? 0);
      return {
        id: r.id,
        key: r.jira_issue_key ?? (code && r.number ? `${code}-${r.number}` : null),
        title: r.title,
        done: r.status === "done",
        estimate: estimate || null,
        assignee: p ? (p.full_name ?? p.email) : null,
      };
    });
  }

  // Registrerad tid på ärendena och deras deluppgifter
  const ids = tasks.map((t) => t.id);
  const spent = new Map<string, number>();
  if (ids.length) {
    const { data: subs } = await supabase.from("tasks").select("id, parent_id").in("parent_id", ids);
    const parentOf = new Map((subs ?? []).map((s) => [s.id, s.parent_id!]));
    const { data: totals } = await fetchIn([...ids, ...parentOf.keys()], (chunk) => supabase.rpc("task_time_totals", { task_ids: chunk }), 500);
    for (const row of (totals ?? []) as { task_id: string; hours: number | string }[]) {
      const id = parentOf.get(row.task_id) ?? row.task_id;
      spent.set(id, (spent.get(id) ?? 0) + Number(row.hours));
    }
  }

  return {
    id: sprint.id,
    name: sprint.name,
    starts_on: sprint.starts_on,
    ends_on: sprint.ends_on,
    closed_at: sprint.closed_at,
    next_sprint: snapshot?.next_sprint ?? null,
    tasks: tasks.map((t) => ({ ...t, spent: spent.get(t.id) ?? 0 })),
    complete: Boolean(snapshot?.tasks),
  };
}
