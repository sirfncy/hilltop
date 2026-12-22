"use server";

import { after } from "next/server";
import { autoEstimateTask } from "@/lib/aiEstimate";
import { getT } from "@/lib/locale";
import { isCustomerUser } from "@/lib/customerRules";
import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Result = { error?: string };
const DEMO = { error: "Demoläge – inget sparas." };

function refresh(projectId?: string) {
  revalidatePath("/braden");
  revalidatePath(projectId ? `/kunder/${projectId}` : "/kunder", projectId ? "page" : "layout");
  revalidatePath("/allokering");
}

// ---------- Sprintplanering ----------

/** Skapar en kommande (planerad) sprint. Det kan finnas flera. */
export async function planNextSprint(projectId: string, name: string, endsOn: string | null): Promise<Result & { id?: string }> {
  const tr = await getT();
  if (!name.trim()) return { error: tr("Ge sprinten ett namn.") };
  if (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return { error: tr("Ogiltigt slutdatum.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sprints")
    .insert({ project_id: projectId, name: name.trim(), ends_on: endsOn, status: "planned" })
    .select("id")
    .single();
  if (error?.code === "23505") return { error: tr("Kör databasändringen först – just nu går det bara att ha en planerad sprint.") };
  if (error) return { error: tr("Sprinten kunde inte skapas.") };
  refresh(projectId);
  return { id: data?.id };
}

export async function updatePlannedSprint(sprintId: string, change: { name?: string; ends_on?: string | null }): Promise<Result> {
  const tr = await getT();
  if (change.name !== undefined && !change.name.trim()) return { error: tr("Sprinten måste ha ett namn.") };
  if (change.ends_on && !/^\d{4}-\d{2}-\d{2}$/.test(change.ends_on)) return { error: tr("Ogiltigt slutdatum.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  // Bara namn och slutdatum får ändras här – inget annat som råkar följa med i anropet (t.ex. status)
  const patch = { ...(change.name !== undefined && { name: change.name.trim() }), ...(change.ends_on !== undefined && { ends_on: change.ends_on }) };
  const { data, error } = await supabase.from("sprints").update(patch).eq("id", sprintId).eq("status", "planned").select("id");
  // Inga rader = databasen nekade (t.ex. inte behörig) – säg det i stället för att låtsas att det sparades
  return error || !data?.length ? { error: tr("Sprinten kunde inte sparas.") } : {};
}

/** Tar bort en planerad sprint. Ärendena i den går tillbaka till backloggen. */
export async function deletePlannedSprint(projectId: string, sprintId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("sprints").delete().eq("id", sprintId).eq("status", "planned").select("id");
  if (error || !data?.length) return { error: tr("Sprinten kunde inte tas bort.") };
  refresh(projectId);
  return {};
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ManyResult = { error?: string; failed?: string[] };

/** Ärendena (med deluppgifter) i ett projekt får samma ändring i ett enda steg. Ger id:n på dem som inte ändrades. */
async function updateInProject(projectId: string, taskIds: string[], change: { sprint_id: string | null } | { in_backlog: boolean }): Promise<string[]> {
  const ids = taskIds.filter((id) => UUID.test(id));
  if (!ids.length) return taskIds;
  const supabase = await createClient();
  if ("sprint_id" in change && change.sprint_id) {
    // Sprinten måste höra till samma kund, annars försvinner ärendet från sitt eget bräde
    const { data: sprint } = await supabase.from("sprints").select("id").eq("id", change.sprint_id).eq("project_id", projectId).maybeSingle();
    if (!sprint) return taskIds;
  }
  const list = ids.join(",");
  const { data, error } = await supabase.from("tasks").update(change).or(`id.in.(${list}),parent_id.in.(${list})`).eq("project_id", projectId).select("id");
  if (error) return taskIds;
  const done = new Set((data ?? []).map((r) => r.id as string));
  return taskIds.filter((id) => !done.has(id));
}

/** Samma flytt för flera ärenden, grupperat per kund: ett steg i databasen och en omhämtning per kund. */
async function moveMany<T extends { id: string; projectId: string }>(items: T[], keyOf: (item: T) => string, changeOf: (item: T) => Parameters<typeof updateInProject>[2]): Promise<ManyResult> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error), failed: items.map((x) => x.id) };
  // Kunder planerar inte: sprint och backlog är teamets
  if (await isCustomerUser()) return { error: tr("Ärendet kunde inte flyttas."), failed: items.map((x) => x.id) };
  const groups = new Map<string, T[]>();
  for (const item of items.slice(0, 200)) groups.set(`${item.projectId}|${keyOf(item)}`, [...(groups.get(`${item.projectId}|${keyOf(item)}`) ?? []), item]);
  const failed = (
    await Promise.all([...groups.values()].map((group) => updateInProject(group[0].projectId, group.map((x) => x.id), changeOf(group[0]))))
  ).flat();
  for (const projectId of new Set(items.map((x) => x.projectId))) refresh(projectId);
  return failed.length ? { error: tr("Ärendet kunde inte flyttas."), failed } : {};
}

/** Flyttar ett ärende (med deluppgifter) till en sprint, eller tillbaka till backloggen (null). */
export async function setTaskSprint(projectId: string, taskId: string, sprintId: string | null): Promise<Result> {
  if (isSupabaseConfigured && !UUID.test(taskId)) return { error: (await getT())("Ogiltigt ärende.") };
  const { error } = await setTasksSprint([{ id: taskId, projectId, sprintId }]);
  return error ? { error } : {};
}

/** Flera markerade ärenden till en sprint (eller backloggen) i ett anrop. */
export async function setTasksSprint(items: { id: string; projectId: string; sprintId: string | null }[]): Promise<ManyResult> {
  return moveMany(items, (x) => x.sprintId ?? "", (x) => ({ sprint_id: x.sprintId }));
}

/** Löpande kunder: lägger ärendet (med deluppgifter) i backloggen eller på brädet. */
export async function setTaskBacklog(projectId: string, taskId: string, inBacklog: boolean): Promise<Result> {
  if (isSupabaseConfigured && !UUID.test(taskId)) return { error: (await getT())("Ogiltigt ärende.") };
  const { error } = await setTasksBacklog([{ id: taskId, projectId, inBacklog }]);
  return error ? { error } : {};
}

/** Löpande kunder: flera markerade ärenden till backloggen eller brädet i ett anrop. */
export async function setTasksBacklog(items: { id: string; projectId: string; inBacklog: boolean }[]): Promise<ManyResult> {
  return moveMany(items, (x) => String(x.inBacklog), (x) => ({ in_backlog: x.inBacklog }));
}

// ---------- Medlemmar ----------

/** Lägger till en befintlig användare i projektet. */
/** Kunder hanterar inte medlemmar, och en kund är låst till sitt projekt (kan varken läggas till i andra eller tas bort). */
async function memberGuard(supabase: Awaited<ReturnType<typeof createClient>>, targetId: string, adding = false): Promise<string | null> {
  const auth = await getAuth();
  const { data: rows } = await supabase.from("profiles").select("id, user_type").in("id", [auth.user?.id ?? "", targetId]);
  if (rows?.find((r) => r.id === auth.user?.id)?.user_type === "kund") return "Kunder kan inte ändra projektets medlemmar.";
  if (rows?.find((r) => r.id === targetId)?.user_type === "kund") {
    // En kund som står utan projekt (t.ex. inaktiverad och aktiverad igen) måste gå att lägga tillbaka
    const { count } = await supabase.from("project_members").select("user_id", { count: "exact", head: true }).eq("user_id", targetId);
    if (!adding || (count ?? 0) > 0) return "En kund tillhör ett enda projekt och kan inte flyttas eller läggas till i andra.";
  }
  return null;
}

export async function addProjectMember(projectId: string, userId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const guard = await memberGuard(supabase, userId, true);
  if (guard) return { error: tr(guard) };
  const { error } = await supabase.from("project_members").insert({ project_id: projectId, user_id: userId });
  if (error && error.code !== "23505") return { error: tr("Personen kunde inte läggas till. Bara projektets medlemmar och admin kan bjuda in.") };
  refresh(projectId);
  return {};
}

export async function removeProjectMember(projectId: string, userId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const guard = await memberGuard(supabase, userId);
  if (guard) return { error: tr(guard) };
  const { count } = await supabase.from("project_members").select("user_id", { count: "exact", head: true }).eq("project_id", projectId);
  if ((count ?? 0) <= 1) return { error: tr("Projektet måste ha minst en medlem.") };
  const { data, error } = await supabase.from("project_members").delete().eq("project_id", projectId).eq("user_id", userId).select("user_id");
  if (error || !data?.length) return { error: tr("Personen kunde inte tas bort.") };
  refresh(projectId);
  return {};
}

// ---------- Dokument ----------

function kindOf(url: string): "doc" | "sheet" | "slides" | "other" {
  if (/docs\.google\.com\/document/.test(url)) return "doc";
  if (/docs\.google\.com\/spreadsheets/.test(url)) return "sheet";
  if (/docs\.google\.com\/presentation/.test(url)) return "slides";
  return "other";
}

export async function addProjectDocument(projectId: string, title: string, url: string): Promise<Result> {
  const tr = await getT();
  const cleanUrl = url.trim();
  if (!/^https:\/\//.test(cleanUrl)) return { error: tr("Klistra in en länk som börjar med https://") };
  const cleanTitle = title.trim() || (kindOf(cleanUrl) === "sheet" ? "Kalkylark" : kindOf(cleanUrl) === "doc" ? "Dokument" : "Länk");
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { error } = await supabase
    .from("project_documents")
    .insert({ project_id: projectId, title: cleanTitle, url: cleanUrl, kind: kindOf(cleanUrl) });
  if (error) return { error: tr("Dokumentet kunde inte sparas.") };
  refresh(projectId);
  return {};
}

export async function deleteProjectDocument(projectId: string, id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_documents").delete().eq("id", id).select("id");
  if (error || !data?.length) return { error: tr("Dokumentet kunde inte tas bort.") };
  refresh(projectId);
  return {};
}

// ---------- Nytt ärende från projektsidan ----------

export async function createProjectTask(
  projectId: string,
  input: { title: string; assignee_id: string | null; estimate_hours: number | null; description?: string | null; epic_id?: string | null; in_backlog?: boolean },
): Promise<Result> {
  const tr = await getT();
  const title = input.title.trim();
  if (!title) return { error: tr("Skriv en titel.") };
  const est = input.estimate_hours;
  if (est != null && (!Number.isFinite(est) || est < 0 || est > 1000)) return { error: tr("Estimatet ska vara mellan 0 och 1000 timmar.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const auth = await getAuth();
  // Kunder får bara skapa ärenden i projekt de har tillgång till (RLS släpper bara igenom deras egna projekt)
  const { data: mine } = await supabase.from("profiles").select("user_type").eq("id", auth.user?.id ?? "").maybeSingle();
  if (mine?.user_type === "kund") {
    const { data: project } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
    if (!project) return { error: tr("Du har inte tillgång till det projektet.") };
    if (input.assignee_id) {
      const { data: member } = await supabase.from("project_members").select("user_id").eq("project_id", projectId).eq("user_id", input.assignee_id).maybeSingle();
      if (!member) return { error: tr("Personen är inte med i projektet.") };
    }
  }
  const { data: created, error } = await supabase.from("tasks").insert({
    title,
    project_id: projectId,
    assignee_id: input.assignee_id === undefined ? auth.user?.id : input.assignee_id,
    estimate_hours: input.estimate_hours,
    description: input.description?.trim() || null,
    epic_id: input.epic_id || null,
    in_backlog: input.in_backlog ?? false,
    status: "inbox", // databasen lägger det i brädets första kolumn och tar dess status
  }).select("id").single();
  if (error) return { error: tr("Ärendet kunde inte sparas.") };
  if (input.estimate_hours == null) after(() => autoEstimateTask(created.id));
  refresh(projectId);
  return {};
}
