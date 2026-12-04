"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { draftReleaseNotes } from "@/lib/releaseNotes";

type Result = { error?: string };

const DEMO = { error: "Demoläge – releaser sparas inte." };
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

function refresh() {
  revalidatePath("/projekt", "layout");
}

const nameTaken = (error: { code?: string }) => error.code === "23505";

/** Skapar en ny release i projektet, med kommentar (release notes) och valda ärenden. */
export async function createRelease(
  projectId: string,
  input: { name: string; release_date?: string | null; description?: string | null; notes?: string | null; taskIds?: string[] },
): Promise<Result> {
  const name = input.name.trim();
  if (!name) return { error: "Ge releasen ett namn." };
  if (input.release_date && !isDate(input.release_date)) return { error: "Ogiltigt datum." };
  if (!isSupabaseConfigured) return DEMO;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("releases")
    .insert({
      project_id: projectId,
      name,
      release_date: input.release_date || null,
      description: input.description?.trim() || null,
      notes: input.notes?.trim() ? input.notes : null,
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("createRelease:", error?.message);
    return { error: error && nameTaken(error) ? "Det finns redan en release med det namnet." : "Releasen kunde inte skapas." };
  }
  if (input.taskIds?.length) {
    const { error: taskError } = await supabase.from("tasks").update({ release_id: data.id }).in("id", input.taskIds).eq("project_id", projectId);
    if (taskError) {
      console.error("createRelease tasks:", taskError.message);
      refresh();
      return { error: "Releasen skapades, men ärendena kunde inte läggas till." };
    }
  }
  refresh();
  return {};
}

/** Claude föreslår en kommentar utifrån valda ärenden. */
export async function suggestReleaseNotes(name: string, taskIds: string[]): Promise<Result & { text?: string }> {
  return draftReleaseNotes(name, taskIds);
}

/** Ändrar namn, datum, beskrivning, release notes eller status. */
export async function updateRelease(
  id: string,
  patch: {
    name?: string;
    description?: string | null;
    notes?: string | null;
    start_date?: string | null;
    release_date?: string | null;
    status?: "unreleased" | "released" | "archived";
  },
): Promise<Result> {
  const change: Record<string, string | null> = {};
  if (patch.name !== undefined) {
    if (!patch.name.trim()) return { error: "Namnet får inte vara tomt." };
    change.name = patch.name.trim();
  }
  if (patch.description !== undefined) change.description = patch.description?.trim() || null;
  if (patch.notes !== undefined) change.notes = patch.notes?.trim() ? patch.notes : null;
  for (const key of ["start_date", "release_date"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value && !isDate(value)) return { error: "Ogiltigt datum." };
    change[key] = value || null;
  }
  if (patch.status) {
    change.status = patch.status;
    if (patch.status === "unreleased") change.released_at = null;
    if (patch.status === "released") change.released_at = new Date().toISOString();
  }
  if (Object.keys(change).length === 0) return {};
  if (!isSupabaseConfigured) return DEMO;

  const supabase = await createClient();
  const { error } = await supabase.from("releases").update(change).eq("id", id);
  if (error) {
    console.error("updateRelease:", error.message);
    return { error: nameTaken(error) ? "Det finns redan en release med det namnet." : "Releasen kunde inte sparas." };
  }
  refresh();
  return {};
}

/** Lägger ett ärende i en release, eller tar bort det (releaseId = null). */
export async function setTaskRelease(taskId: string, releaseId: string | null): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();

  if (releaseId) {
    const [{ data: task }, { data: release }] = await Promise.all([
      supabase.from("tasks").select("project_id").eq("id", taskId).maybeSingle(),
      supabase.from("releases").select("project_id").eq("id", releaseId).maybeSingle(),
    ]);
    if (!task || !release) return { error: "Ärendet eller releasen hittades inte." };
    if (task.project_id !== release.project_id) return { error: "Ärendet hör till ett annat projekt." };
  }

  const { error } = await supabase.from("tasks").update({ release_id: releaseId }).eq("id", taskId);
  if (error) {
    console.error("setTaskRelease:", error.message);
    return { error: releaseId ? "Ärendet kunde inte läggas till." : "Ärendet kunde inte tas bort från releasen." };
  }
  refresh();
  return {};
}

/** Markerar releasen som släppt (med tidpunkt nu). */
export async function markReleased(id: string): Promise<Result> {
  return updateRelease(id, { status: "released" });
}

/** Tar bort releasen. Ärendena ligger kvar, utan release. */
export async function deleteRelease(id: string): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const { error } = await supabase.from("releases").delete().eq("id", id);
  if (error) {
    console.error("deleteRelease:", error.message);
    return { error: "Releasen kunde inte tas bort." };
  }
  refresh();
  return {};
}
