"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getT } from "@/lib/locale";

type Result = { error?: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SAVE_ERROR = "Det gick inte att spara. Du kan bara planera din egen tid.";
const round = (h: number) => Math.round(h * 10) / 10;

/**
 * Lägger en blockad på ett projekt för en eller flera veckor (samma timmar varje vecka), med kommentar.
 */
export async function addBlock(input: {
  userId: string;
  projectId: string;
  weeks: string[];
  hoursPerWeek: number;
  note: string;
  taskId?: string | null;
}): Promise<Result> {
  const tr = await getT();
  const { userId, projectId, weeks } = input;
  const hours = round(input.hoursPerWeek);
  if (!userId || !projectId) return { error: tr("Välj ett projekt.") };
  if (weeks.length === 0 || weeks.length > 52 || !weeks.every((w) => DATE.test(w))) return { error: tr("Välj vecka.") };
  if (!Number.isFinite(hours) || hours <= 0 || hours > 168) return { error: tr("Ange timmar mellan 0 och 168.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – allokeringar sparas inte.") };

  const supabase = await createClient();
  const note = input.note.trim().slice(0, 300) || null;
  const { error } = await supabase
    .from("allocations")
    .insert(weeks.map((week_start) => ({ user_id: userId, project_id: projectId, week_start, hours, note, kind: "block", task_id: input.taskId || null })));
  if (error) {
    console.error("addBlock:", error.message);
    return { error: tr(SAVE_ERROR) };
  }
  revalidatePath("/allokering");
  return {};
}

/** Ändrar timmarna på en blockad. 0 tar bort den. */
export async function updateBlock(id: string, hours: number): Promise<Result> {
  const tr = await getT();
  const rounded = round(hours);
  if (!id) return { error: tr("Okänd blockad.") };
  if (!Number.isFinite(rounded) || rounded < 0 || rounded > 168) return { error: tr("Ange timmar mellan 0 och 168.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – allokeringar sparas inte.") };

  const supabase = await createClient();
  // .select() så vi märker om ingen rad ändrades (t.ex. saknad behörighet) – annars "lyckas" det tyst
  const { data, error } =
    rounded === 0
      ? await supabase.from("allocations").delete().eq("id", id).select("id")
      : await supabase.from("allocations").update({ hours: rounded, updated_at: new Date().toISOString() }).eq("id", id).select("id");
  if (error || !data?.length) {
    console.error("updateBlock:", error?.message ?? "ingen rad ändrades");
    return { error: tr(SAVE_ERROR) };
  }
  revalidatePath("/allokering");
  return {};
}

export async function deleteBlock(id: string): Promise<Result> {
  return updateBlock(id, 0);
}

/**
 * Justerar sprinttiden för en person, ett projekt och en vecka (när man drar i tiden).
 * `hours` = null återställer till den automatiska fördelningen.
 */
export async function saveSprintHours(userId: string, projectId: string, weekStart: string, hours: number | null): Promise<Result> {
  const tr = await getT();
  if (!userId || !projectId) return { error: tr("Välj ett projekt.") };
  if (!DATE.test(weekStart)) return { error: tr("Ogiltig vecka.") };
  if (hours !== null && (!Number.isFinite(hours) || hours < 0 || hours > 168)) return { error: tr("Ange timmar mellan 0 och 168.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – allokeringar sparas inte.") };

  const supabase = await createClient();
  const key = { user_id: userId, project_id: projectId, week_start: weekStart, kind: "sprint" };
  // Partiellt unikt index går inte att upserta mot – ta bort och lägg in på nytt
  let { error } = await supabase.from("allocations").delete().match(key);
  if (!error && hours !== null) ({ error } = await supabase.from("allocations").insert({ ...key, hours: round(hours) }));
  if (error) {
    console.error("saveSprintHours:", error.message);
    return { error: tr(SAVE_ERROR) };
  }
  revalidatePath("/allokering");
  return {};
}
