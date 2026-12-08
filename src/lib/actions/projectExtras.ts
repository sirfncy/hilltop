"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Result = { error?: string };
const DEMO = { error: "Demoläge – inget sparas." };

function refresh(projectId?: string) {
  revalidatePath("/braden");
  revalidatePath(projectId ? `/projekt/${projectId}` : "/projekt", projectId ? "page" : "layout");
  revalidatePath("/allokering");
}

// ---------- Sprintplanering ----------

/** Skapar en kommande (planerad) sprint. Det kan finnas flera. */
export async function planNextSprint(projectId: string, name: string, endsOn: string | null): Promise<Result & { id?: string }> {
  if (!name.trim()) return { error: "Ge sprinten ett namn." };
  if (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return { error: "Ogiltigt slutdatum." };
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sprints")
    .insert({ project_id: projectId, name: name.trim(), ends_on: endsOn, status: "planned" })
    .select("id")
    .single();
  if (error?.code === "23505") return { error: "Kör databasändringen först – just nu går det bara att ha en planerad sprint." };
  if (error) return { error: "Sprinten kunde inte skapas." };
  refresh(projectId);
  return { id: data?.id };
}

export async function updatePlannedSprint(sprintId: string, change: { name?: string; ends_on?: string | null }): Promise<Result> {
  if (change.name !== undefined && !change.name.trim()) return { error: "Sprinten måste ha ett namn." };
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const { error } = await supabase.from("sprints").update(change).eq("id", sprintId).eq("status", "planned");
  return error ? { error: "Sprinten kunde inte sparas." } : {};
}

/** Tar bort en planerad sprint. Ärendena i den går tillbaka till backloggen. */
export async function deletePlannedSprint(projectId: string, sprintId: string): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const { data, error } = await supabase.from("sprints").delete().eq("id", sprintId).eq("status", "planned").select("id");
  if (error || !data?.length) return { error: "Sprinten kunde inte tas bort." };
  refresh(projectId);
  return {};
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Flyttar ett ärende (med deluppgifter) till en sprint, eller tillbaka till backloggen (null). */
export async function setTaskSprint(projectId: string, taskId: string, sprintId: string | null): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  if (!UUID.test(taskId)) return { error: "Ogiltigt ärende." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .update({ sprint_id: sprintId })
    .or(`id.eq.${taskId},parent_id.eq.${taskId}`)
    .eq("project_id", projectId)
    .select("id");
  if (error || !data?.length) return { error: "Ärendet kunde inte flyttas." };
  refresh(projectId);
  return {};
}

// ---------- Medlemmar ----------

/** Lägger till en befintlig användare i projektet. */
/** Kunder hanterar inte medlemmar, och en kund är låst till sitt projekt (kan varken läggas till i andra eller tas bort). */
async function memberGuard(supabase: Awaited<ReturnType<typeof createClient>>, targetId: string): Promise<string | null> {
  const { data: auth } = await supabase.auth.getUser();
  const { data: rows } = await supabase.from("profiles").select("id, user_type").in("id", [auth.user?.id ?? "", targetId]);
  if (rows?.find((r) => r.id === auth.user?.id)?.user_type === "kund") return "Kunder kan inte ändra projektets medlemmar.";
  if (rows?.find((r) => r.id === targetId)?.user_type === "kund") return "En kund tillhör ett enda projekt och kan inte flyttas eller läggas till i andra.";
  return null;
}

export async function addProjectMember(projectId: string, userId: string): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const guard = await memberGuard(supabase, userId);
  if (guard) return { error: guard };
  const { error } = await supabase.from("project_members").insert({ project_id: projectId, user_id: userId });
  if (error && error.code !== "23505") return { error: "Personen kunde inte läggas till. Bara projektets medlemmar och admin kan bjuda in." };
  refresh(projectId);
  return {};
}

export async function removeProjectMember(projectId: string, userId: string): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const guard = await memberGuard(supabase, userId);
  if (guard) return { error: guard };
  const { count } = await supabase.from("project_members").select("user_id", { count: "exact", head: true }).eq("project_id", projectId);
  if ((count ?? 0) <= 1) return { error: "Projektet måste ha minst en medlem." };
  const { data, error } = await supabase.from("project_members").delete().eq("project_id", projectId).eq("user_id", userId).select("user_id");
  if (error || !data?.length) return { error: "Personen kunde inte tas bort." };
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
  const cleanUrl = url.trim();
  if (!/^https:\/\//.test(cleanUrl)) return { error: "Klistra in en länk som börjar med https://" };
  const cleanTitle = title.trim() || (kindOf(cleanUrl) === "sheet" ? "Kalkylark" : kindOf(cleanUrl) === "doc" ? "Dokument" : "Länk");
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const { error } = await supabase
    .from("project_documents")
    .insert({ project_id: projectId, title: cleanTitle, url: cleanUrl, kind: kindOf(cleanUrl) });
  if (error) return { error: "Dokumentet kunde inte sparas." };
  refresh(projectId);
  return {};
}

export async function deleteProjectDocument(projectId: string, id: string): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const { error } = await supabase.from("project_documents").delete().eq("id", id);
  if (error) return { error: "Dokumentet kunde inte tas bort." };
  refresh(projectId);
  return {};
}

// ---------- Nytt ärende från projektsidan ----------

export async function createProjectTask(
  projectId: string,
  input: { title: string; assignee_id: string | null; estimate_hours: number | null; description?: string | null; epic_id?: string | null },
): Promise<Result> {
  const title = input.title.trim();
  if (!title) return { error: "Skriv en titel." };
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  // Kunder får bara skapa ärenden i projekt de har tillgång till (RLS släpper bara igenom deras egna projekt)
  const { data: mine } = await supabase.from("profiles").select("user_type").eq("id", auth.user?.id ?? "").maybeSingle();
  if (mine?.user_type === "kund") {
    const { data: project } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
    if (!project) return { error: "Du har inte tillgång till det projektet." };
    if (input.assignee_id) {
      const { data: member } = await supabase.from("project_members").select("user_id").eq("project_id", projectId).eq("user_id", input.assignee_id).maybeSingle();
      if (!member) return { error: "Personen är inte med i projektet." };
    }
  }
  const { error } = await supabase.from("tasks").insert({
    title,
    project_id: projectId,
    assignee_id: input.assignee_id === undefined ? auth.user?.id : input.assignee_id,
    estimate_hours: input.estimate_hours,
    description: input.description?.trim() || null,
    epic_id: input.epic_id || null,
    status: "inbox", // databasen lägger det i brädets första kolumn och tar dess status
  });
  if (error) return { error: "Ärendet kunde inte sparas." };
  refresh(projectId);
  return {};
}
