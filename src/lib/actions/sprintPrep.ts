"use server";

import { getCurrentProfile } from "@/lib/auth";
import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Result = { error?: string };

export type PrepTask = {
  id: string;
  key: string | null;
  title: string;
  hours: number;
  assignee_id: string | null;
  epic_id: string | null;
  epic_name: string | null;
  /** Vilken planerad sprint ärendet ligger i (null = backloggen) */
  sprint_id: string | null;
  /** Löpande kunder: ligger i backloggen (inte på brädet) */
  in_backlog: boolean;
};

export type PrepData = {
  backlog: PrepTask[];
  planned: { id: string; name: string; ends_on: string | null }[];
};

/** Backloggen och de planerade sprintarna för ett projekt – underlag för att förbereda en sprint. */
export async function getSprintPrep(projectId: string): Promise<PrepData> {
  if (!isSupabaseConfigured) return { backlog: [], planned: [] };
  const supabase = await createClient();
  const [{ data: planned }, { data: project }] = await Promise.all([
    supabase
      .from("sprints")
      .select("id, name, ends_on")
      .eq("project_id", projectId)
      .eq("status", "planned")
      .order("starts_on", { ascending: true, nullsFirst: false }),
    supabase.from("projects").select("code").eq("id", projectId).maybeSingle(),
  ]);
  const plannedIds = (planned ?? []).map((s) => s.id);

  let query = supabase
    .from("tasks")
    .select("id, number, title, estimate_hours, assignee_id, epic_id, sprint_id, in_backlog, jira_issue_key, epics(name)")
    .eq("project_id", projectId)
    .is("parent_id", null)
    .neq("status", "done")
    .order("list_order", { ascending: true, nullsFirst: false });
  query = plannedIds.length ? query.or(`sprint_id.is.null,sprint_id.in.(${plannedIds.join(",")})`) : query.is("sprint_id", null);
  const { data: tasks } = await query;

  const ids = (tasks ?? []).map((t) => t.id);
  const subHours = new Map<string, number>();
  if (ids.length) {
    const { data: subs } = await supabase.from("tasks").select("parent_id, estimate_hours").in("parent_id", ids);
    for (const s of subs ?? []) subHours.set(s.parent_id!, (subHours.get(s.parent_id!) ?? 0) + Number(s.estimate_hours ?? 0));
  }

  const code = project?.code ?? null;
  return {
    planned: (planned ?? []) as PrepData["planned"],
    backlog: (tasks ?? []).map((t) => ({
      id: t.id,
      key: t.jira_issue_key ?? (code && t.number ? `${code}-${t.number}` : null),
      title: t.title,
      hours: Number(t.estimate_hours ?? 0) + (subHours.get(t.id) ?? 0),
      assignee_id: t.assignee_id,
      epic_id: t.epic_id,
      epic_name: (t.epics as unknown as { name: string } | null)?.name ?? null,
      sprint_id: t.sprint_id,
      in_backlog: Boolean(t.in_backlog),
    })),
  };
}

/**
 * Sparar förberedelsen: den planerade sprinten (skapas om den saknas) får exakt de valda ärendena
 * (med deluppgifter). Bortvalda går tillbaka till backloggen.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveSprintPrep(
  projectId: string,
  sprintId: string | null,
  name: string,
  endsOn: string | null,
  taskIds: string[],
): Promise<Result & { id?: string }> {
  const tr = await getT();
  if (!name.trim()) return { error: tr("Ge sprinten ett namn.") };
  if (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return { error: tr("Ogiltigt slutdatum.") };
  if (!taskIds.every((t) => UUID.test(t))) return { error: tr("Ogiltigt ärende.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – sprintar sparas inte.") };
  if ((await getCurrentProfile())?.user_type === "kund") return { error: tr("Kunder kan inte skapa eller ändra sprintar.") };
  const supabase = await createClient();

  let id = sprintId;
  if (id) {
    const { error } = await supabase.from("sprints").update({ name: name.trim(), ends_on: endsOn }).eq("id", id).eq("status", "planned");
    if (error) return { error: tr("Sprinten kunde inte sparas.") };
  } else {
    const { data, error } = await supabase
      .from("sprints")
      .insert({ project_id: projectId, name: name.trim(), ends_on: endsOn, status: "planned" })
      .select("id")
      .single();
    if (error || !data) return { error: tr("Sprinten kunde inte skapas.") };
    id = data.id;
  }

  // Bortvalda tillbaka till backloggen, valda in i sprinten
  const { data: current } = await supabase.from("tasks").select("id").eq("project_id", projectId).eq("sprint_id", id).is("parent_id", null);
  const removed = (current ?? []).map((t) => t.id).filter((tid) => !taskIds.includes(tid));
  if (removed.length) {
    const list = `(${removed.join(",")})`;
    const { error: outError } = await supabase.from("tasks").update({ sprint_id: null }).eq("project_id", projectId).or(`id.in.${list},parent_id.in.${list}`);
    if (outError) return { error: tr("Ärendena kunde inte uppdateras.") };
  }
  if (taskIds.length) {
    const list = `(${taskIds.join(",")})`;
    const { error: inError } = await supabase.from("tasks").update({ sprint_id: id }).eq("project_id", projectId).or(`id.in.${list},parent_id.in.${list}`);
    if (inError) return { error: tr("Ärendena kunde inte läggas i sprinten.") };
  }

  revalidatePath("/braden");
  revalidatePath("/projekt", "layout");
  revalidatePath("/allokering");
  return { id: id! };
}
