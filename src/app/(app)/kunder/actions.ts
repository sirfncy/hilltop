"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured, supabaseUrl } from "@/lib/supabase/config";
import { driveFolderId, getDriveFolderName, getGoogleAccessToken } from "@/lib/google";
import type { ProjectSettings } from "@/lib/types";

export type FormState = { error?: string } | undefined;

const DEMO_ERROR = "Demoläge – inget sparas. Koppla Supabase för att skapa på riktigt.";

async function requireUser() {
  const supabase = await createClient();
  const data = await getAuth();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/** Skapar ett projekt (projektets medlemmar och admin – styrs av RLS). Brädet skapas av databasen. */
export async function createProject(_: FormState, formData: FormData): Promise<FormState> {
  const tr = await getT();
  const name = String(formData.get("name") ?? "").trim();
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  if (!name) return { error: tr("Ge projektet ett namn.") };
  if (!/^[A-Z][A-Z0-9]{1,2}$/.test(code)) {
    return { error: tr("Nyckeln ska vara 2–3 tecken, versaler och siffror, och börja med en bokstav.") };
  }
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };

  const { supabase, user } = await requireUser();
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (me?.role !== "admin") return { error: tr("Du har inte behörighet att skapa projekt.") };
  // Id skapas här: du blir medlem först när raden finns, så den kan inte läsas tillbaka i samma anrop
  const data = { id: crypto.randomUUID() };
  const { error } = await supabase.from("projects").insert({ id: data.id, name, code, project_manager_id: user.id, work_mode: "continuous" });

  if (error) {
    if (error.code === "23505") return { error: tr("Nyckeln {code} används redan av ett annat projekt.", { code }) };
    if (error.code === "42501") return { error: tr("Du har inte behörighet att skapa projekt.") };
    return { error: tr("Projektet kunde inte sparas.") };
  }

  revalidatePath("/kunder");
  redirect(`/kunder/${data.id}?ny=1`); // inställningarna öppnas direkt första gången
}

/** Skapar en task i ett projekt. Nummer (t.ex. HIL-4) och kolumn sätts av databasen. */
export async function createTask(projectId: string, _: FormState, formData: FormData): Promise<FormState> {
  const tr = await getT();
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return { error: tr("Skriv en titel.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };

  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("tasks")
    .insert({ title, project_id: projectId, assignee_id: user.id, status: "inbox" });

  if (error) return { error: tr("Tasken kunde inte sparas.") };
  revalidatePath(`/kunder/${projectId}`);
  revalidatePath("/braden");
  return {};
}

/** Byter namn på ett projekt (projektets medlemmar och admin – styrs av RLS). Brädet byter namn automatiskt. */
export async function renameProject(projectId: string, name: string): Promise<{ error?: string }> {
  const tr = await getT();
  const clean = name.trim();
  if (!clean) return { error: tr("Projektet måste ha ett namn.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };

  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("projects").update({ name: clean }).eq("id", projectId).select("id");
  if (error) return { error: tr("Namnet kunde inte sparas.") };
  if (!data?.length) return { error: tr("Bara projektets medlemmar och admin kan byta namn på projekt.") };

  revalidatePath("/kunder", "layout");
  revalidatePath("/braden");
  return {};
}

// ---------- Inställningar (kugghjulet – bara admin) ----------

async function requireAdmin() {
  const { supabase, user } = await requireUser();
  const { data } = await supabase.from("profiles").select("role, user_type").eq("id", user.id).maybeSingle();
  // Kunder ändrar aldrig kundens inställningar, oavsett roll
  if (data?.role !== "admin" || data?.user_type === "kund") return null;
  return { supabase, user };
}

function refreshProject(projectId: string) {
  revalidatePath("/kunder", "layout");
  revalidatePath(`/kunder/${projectId}`);
  revalidatePath("/braden");
  revalidatePath("/tidrapportering");
  revalidatePath("/veckoplan");
  revalidatePath("/allokering");
}

type SettingsPatch = Partial<Pick<ProjectSettings, "billable" | "support_enabled" | "status" | "project_manager_id" | "work_mode" | "hourly_rate">>;

/** Admin: debiterbart, aktivt/pausat, projektledare, sprintar/löpande och timpris. Budget sätts per projekt (delprojekt), inte på kunden. */
export async function updateProjectSettings(projectId: string, patch: SettingsPatch): Promise<{ error?: string }> {
  const tr = await getT();
  if (patch.status && !["aktivt", "pausat"].includes(patch.status)) return { error: tr("Okänd status.") };
  if (patch.work_mode && !["sprint", "continuous"].includes(patch.work_mode)) return { error: tr("Okänt arbetssätt.") };
  if (patch.hourly_rate !== undefined && patch.hourly_rate !== null && !(Number.isFinite(patch.hourly_rate) && patch.hourly_rate >= 0 && patch.hourly_rate < 100000)) return { error: tr("Ange ett timpris mellan 0 och 99 999 kr.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const admin = await requireAdmin();
  if (!admin) return { error: tr("Bara admin kan ändra projektets inställningar.") };
  const { data, error } = await admin.supabase.from("projects").update(patch).eq("id", projectId).select("id");
  if (error) {
    console.error("updateProjectSettings:", error.message);
    return { error: tr("Inställningen kunde inte sparas.") };
  }
  if (!data?.length) return { error: tr("Projektet hittades inte.") };
  refreshProject(projectId);
  return {};
}

/** Admin: byter kundens nyckel (t.ex. WEB). Ärendenas nummer följer med, eftersom nyckeln räknas fram vid visning. */
export async function updateProjectCode(projectId: string, input: string): Promise<{ error?: string }> {
  const tr = await getT();
  const code = input.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{1,2}$/.test(code)) {
    return { error: tr("Nyckeln ska vara 2–3 tecken, versaler och siffror, och börja med en bokstav.") };
  }
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const admin = await requireAdmin();
  if (!admin) return { error: tr("Bara admin kan ändra projektets inställningar.") };
  const { data, error } = await admin.supabase.from("projects").update({ code }).eq("id", projectId).select("id");
  if (error) {
    if (error.code === "23505") return { error: tr("Nyckeln {code} används redan av ett annat projekt.", { code }) };
    console.error("updateProjectCode:", error.message);
    return { error: tr("Inställningen kunde inte sparas.") };
  }
  if (!data?.length) return { error: tr("Projektet hittades inte.") };
  refreshProject(projectId);
  revalidatePath("/braden");
  revalidatePath("/mitt-arbete");
  return {};
}

/**
 * Admin: kopplar en Google Drive-mapp till projektet (länk eller id). Tom text tar bort kopplingen.
 * Mappens namn hämtas om ditt Google-konto får läsa Drive.
 */
export async function setProjectDriveFolder(projectId: string, input: string): Promise<{ error?: string }> {
  const tr = await getT();
  const clean = input.trim();
  const id = clean ? driveFolderId(clean) : null;
  if (clean && !id) return { error: tr("Klistra in länken till mappen, t.ex. https://drive.google.com/drive/folders/…") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const admin = await requireAdmin();
  if (!admin) return { error: tr("Bara admin kan koppla en Drive-mapp.") };
  const token = id ? await getGoogleAccessToken(admin.supabase) : null;
  const name = token && id ? await getDriveFolderName(token, id) : null;
  const { error } = await admin.supabase
    .from("projects")
    .update({ drive_folder_id: id, drive_folder_name: id ? (name ?? "Google Drive-mapp") : null })
    .eq("id", projectId);
  if (error) {
    console.error("setProjectDriveFolder:", error.message);
    return { error: tr("Mappen kunde inte sparas.") };
  }
  refreshProject(projectId);
  return {};
}

// ---------- Subprojekt (fakturering och tidrapportering) ----------

export async function createSubproject(projectId: string, name: string): Promise<{ error?: string }> {
  const tr = await getT();
  const clean = name.trim();
  if (!clean) return { error: tr("Ge projektet ett namn.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const admin = await requireAdmin();
  if (!admin) return { error: tr("Bara admin kan skapa projekt.") };
  const { error } = await admin.supabase.from("subprojects").insert({ project_id: projectId, name: clean });
  if (error) return { error: error.code === "23505" ? tr("Det finns redan ett projekt med det namnet.") : tr("Projektet kunde inte skapas.") };
  refreshProject(projectId);
  return {};
}

export async function updateSubproject(
  projectId: string,
  id: string,
  change: { name?: string; active?: boolean; hourly_rate?: number | null; budget?: number | null },
): Promise<{ error?: string }> {
  const tr = await getT();
  if (change.name !== undefined && !change.name.trim()) return { error: tr("Projektet måste ha ett namn.") };
  if (change.hourly_rate !== undefined && change.hourly_rate !== null && !(Number.isFinite(change.hourly_rate) && change.hourly_rate >= 0 && change.hourly_rate < 100000)) {
    return { error: tr("Ange ett timpris mellan 0 och 99 999 kr.") };
  }
  if (change.budget !== undefined && change.budget !== null && !(Number.isFinite(change.budget) && change.budget >= 0 && change.budget < 100000000)) {
    return { error: tr("Ange en budget mellan 0 och 99 999 999 kr.") };
  }
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const admin = await requireAdmin();
  if (!admin) return { error: tr("Bara admin kan ändra projekt.") };
  const { data: saved, error } = await admin.supabase
    .from("subprojects")
    .update({ ...change, ...(change.name !== undefined && { name: change.name.trim() }) })
    .eq("id", id)
    .eq("project_id", projectId)
    .select("id");
  if (error) return { error: error.code === "23505" ? tr("Det finns redan ett projekt med det namnet.") : tr("Projektet kunde inte sparas.") };
  if (!saved?.length) return { error: tr("Projektet kunde inte sparas.") };
  refreshProject(projectId);
  return {};
}

/**
 * Tar bort ett subprojekt ur inställningar och tidrapportering. Raden ligger kvar (deleted_at),
 * så tid som redan registrerats behåller namn och timpris under Statistik.
 */
export async function deleteSubproject(projectId: string, id: string): Promise<{ error?: string }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const admin = await requireAdmin();
  if (!admin) return { error: tr("Bara admin kan ta bort projekt.") };
  const { data: gone, error } = await admin.supabase
    .from("subprojects")
    .update({ active: false, deleted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("project_id", projectId)
    .select("id");
  if (error || !gone?.length) return { error: tr("Projektet kunde inte tas bort.") };
  refreshProject(projectId);
  return {};
}

/** Sätter projektets ikon (adressen till en bild i Storage). null tar bort den. Kunder kan inte ändra. */
export async function setProjectIcon(projectId: string, url: string | null): Promise<{ error?: string }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  if (url && !url.startsWith(`${supabaseUrl}/storage/v1/object/public/avatars/`)) return { error: tr("Ogiltig bild.") };
  const { supabase, user } = await requireUser();
  const { data: me } = await supabase.from("profiles").select("user_type").eq("id", user.id).maybeSingle();
  if (me?.user_type === "kund") return { error: tr("Du har inte behörighet att ändra projektet.") };
  const { data, error } = await supabase.from("projects").update({ icon_url: url }).eq("id", projectId).select("id");
  if (error || !data?.length) return { error: tr("Ikonen kunde inte sparas.") };
  revalidatePath("/kunder", "layout");
  return {};
}

/** Stjärnmarkerar (eller tar bort markeringen på) ett projekt åt dig. Syns i sidomenyn. Inte för kunder. */
export async function setProjectStar(projectId: string, starred: boolean): Promise<{ error?: string }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase, user } = await requireUser();
  const { error } = starred
    ? await supabase.from("project_stars").upsert({ user_id: user.id, project_id: projectId }, { onConflict: "user_id,project_id" })
    : await supabase.from("project_stars").delete().eq("user_id", user.id).eq("project_id", projectId);
  if (error) return { error: tr("Stjärnan kunde inte sparas.") };
  revalidatePath("/", "layout");
  return {};
}
