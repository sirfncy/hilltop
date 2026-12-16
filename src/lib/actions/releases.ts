"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { autoWriteReleaseNotes } from "@/lib/releaseNotes";

type Result = { error?: string };

const DEMO = { error: "Demoläge – releaser sparas inte." };
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

function refresh() {
  revalidatePath("/projekt", "layout");
}

const nameTaken = (error: { code?: string }) => error.code === "23505";

/** Skapar en ny release i projektet, med kommentar (release notes) och valda ärenden. Utan kommentar skriver Claude den. */
export async function createRelease(
  projectId: string,
  input: { name: string; release_date?: string | null; description?: string | null; notes?: string | null; taskIds?: string[] },
): Promise<Result> {
  const tr = await getT();
  const name = input.name.trim();
  if (!name) return { error: tr("Ge releasen ett namn.") };
  if (input.release_date && !isDate(input.release_date)) return { error: tr("Ogiltigt datum.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };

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
    return { error: error && nameTaken(error) ? tr("Det finns redan en release med det namnet.") : tr("Releasen kunde inte skapas.") };
  }
  if (input.taskIds?.length) {
    const { error: taskError } = await supabase.from("tasks").update({ release_id: data.id }).in("id", input.taskIds).eq("project_id", projectId);
    if (taskError) {
      console.error("createRelease tasks:", taskError.message);
      refresh();
      return { error: tr("Releasen skapades, men ärendena kunde inte läggas till.") };
    }
    if (!input.notes?.trim()) await autoWriteReleaseNotes(data.id);
  }
  refresh();
  return {};
}

/**
 * Efter att ärenden lagts till eller tagits bort: Claude skriver om release notes, om texten är tom eller
 * skriven av Claude och inte ändrad av någon. Anropas i bakgrunden från sidan, så att ändringen inte väntar på Claude.
 */
export async function refreshReleaseNotes(releaseId: string): Promise<{ notes?: string | null; auto?: boolean }> {
  const res = await autoWriteReleaseNotes(releaseId);
  if (!res) return {};
  refresh();
  return res;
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
  const tr = await getT();
  const change: Record<string, string | boolean | null> = {};
  if (patch.name !== undefined) {
    if (!patch.name.trim()) return { error: tr("Namnet får inte vara tomt.") };
    change.name = patch.name.trim();
  }
  if (patch.description !== undefined) change.description = patch.description?.trim() || null;
  if (patch.notes !== undefined) {
    change.notes = patch.notes?.trim() ? patch.notes : null;
    // En människa har ändrat texten – Claude skriver inte över den
    change.notes_auto = false;
  }
  for (const key of ["start_date", "release_date"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value && !isDate(value)) return { error: tr("Ogiltigt datum.") };
    change[key] = value || null;
  }
  if (patch.status) {
    change.status = patch.status;
    if (patch.status === "unreleased") change.released_at = null;
    if (patch.status === "released") change.released_at = new Date().toISOString();
  }
  if (Object.keys(change).length === 0) return {};
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };

  const supabase = await createClient();
  let { data, error } = await supabase.from("releases").update(change).eq("id", id).select("id");
  // Innan kolumnen notes_auto finns i databasen: spara utan den
  if (error && "notes_auto" in change && /notes_auto/.test(error.message)) {
    delete change.notes_auto;
    ({ data, error } = await supabase.from("releases").update(change).eq("id", id).select("id"));
  }
  if (error) {
    console.error("updateRelease:", error.message);
    return { error: nameTaken(error) ? tr("Det finns redan en release med det namnet.") : tr("Releasen kunde inte sparas.") };
  }
  if (!data?.length) return { error: tr("Releasen kunde inte sparas.") };
  refresh();
  return {};
}

/** Lägger ett ärende i en release, eller tar bort det (releaseId = null). */
export async function setTaskRelease(taskId: string, releaseId: string | null): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();

  if (releaseId) {
    const [{ data: task }, { data: release }] = await Promise.all([
      supabase.from("tasks").select("project_id").eq("id", taskId).maybeSingle(),
      supabase.from("releases").select("project_id").eq("id", releaseId).maybeSingle(),
    ]);
    if (!task || !release) return { error: tr("Ärendet eller releasen hittades inte.") };
    if (task.project_id !== release.project_id) return { error: tr("Ärendet hör till ett annat projekt.") };
  }

  const { data, error } = await supabase.from("tasks").update({ release_id: releaseId }).eq("id", taskId).select("id");
  if (error || !data?.length) {
    if (error) console.error("setTaskRelease:", error.message);
    return { error: releaseId ? tr("Ärendet kunde inte läggas till.") : tr("Ärendet kunde inte tas bort från releasen.") };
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
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("releases").delete().eq("id", id).select("id");
  if (error || !data?.length) {
    if (error) console.error("deleteRelease:", error.message);
    return { error: tr("Releasen kunde inte tas bort.") };
  }
  refresh();
  return {};
}
