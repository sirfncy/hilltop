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
  // Veckorna hör ihop som ett block (går att dra ut eller korta senare)
  const groupId = crypto.randomUUID();
  const { error } = await supabase
    .from("allocations")
    .insert(weeks.map((week_start) => ({ user_id: userId, project_id: projectId, week_start, hours, note, kind: "block", task_id: input.taskId || null, group_id: groupId })));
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
  // Ändrar man en vecka i ett block bryts kopplingen: övriga veckor behåller sina timmar men hör inte längre ihop
  const { data: current } = await supabase.from("allocations").select("group_id").eq("id", id).maybeSingle();
  // .select() så vi märker om ingen rad ändrades (t.ex. saknad behörighet) – annars "lyckas" det tyst
  const { data, error } =
    rounded === 0
      ? await supabase.from("allocations").delete().eq("id", id).select("id")
      : await supabase.from("allocations").update({ hours: rounded, updated_at: new Date().toISOString() }).eq("id", id).select("id");
  if (error || !data?.length) {
    console.error("updateBlock:", error?.message ?? "ingen rad ändrades");
    return { error: tr(SAVE_ERROR) };
  }
  if (current?.group_id) {
    const { error: groupError } = await supabase.from("allocations").update({ group_id: null }).eq("group_id", current.group_id);
    if (groupError) console.error("updateBlock group:", groupError.message);
  }
  revalidatePath("/allokering");
  return {};
}

/**
 * Drar ut eller kortar ett block till veckorna `from`–`to` (måndagar). Blockets tid fördelas jämnt
 * på de nya veckorna; veckor som redan varit lämnas orörda. Görs i databasen i ett svep.
 */
export async function resizeBlock(id: string, from: string, to: string): Promise<Result> {
  const tr = await getT();
  if (!id) return { error: tr("Okänd blockad.") };
  if (!DATE.test(from) || !DATE.test(to) || to < from) return { error: tr("Ogiltig vecka.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – allokeringar sparas inte.") };

  const supabase = await createClient();
  const { error } = await supabase.rpc("resize_allocation_group", { p_id: id, p_from: from, p_to: to });
  if (error) {
    console.error("resizeBlock:", error.message);
    // Felen från databasen är skrivna för användaren (svenska nycklar i ordlistan)
    const known = ["Blocket finns inte längre. Ladda om sidan.", "Blocket kan inte börja i en vecka som redan varit.", "För lite tid för att fördela på så många veckor.", "Ett block kan vara högst 52 veckor."];
    return { error: tr(known.includes(error.message) ? error.message : SAVE_ERROR) };
  }
  revalidatePath("/allokering");
  return {};
}

/** Flyttar hela blocket (alla dess veckor) så att det börjar veckan `from`. Timmarna per vecka följer med. */
export async function moveBlock(id: string, from: string): Promise<Result> {
  const tr = await getT();
  if (!id) return { error: tr("Okänd blockad.") };
  if (!DATE.test(from)) return { error: tr("Ogiltig vecka.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – allokeringar sparas inte.") };

  const supabase = await createClient();
  const { error } = await supabase.rpc("move_allocation_group", { p_id: id, p_from: from });
  if (error) {
    console.error("moveBlock:", error.message);
    const known = ["Blocket finns inte längre. Ladda om sidan.", "Blocket kan inte börja i en vecka som redan varit.", "Ett block som redan har börjat kan inte flyttas."];
    return { error: tr(known.includes(error.message) ? error.message : SAVE_ERROR) };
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
  // (uppdatera först, så att en misslyckad sparning inte raderar det som redan stod där)
  let error: { message: string } | null = null;
  if (hours === null) ({ error } = await supabase.from("allocations").delete().match(key));
  else {
    const { data: changed, error: updateError } = await supabase.from("allocations").update({ hours: round(hours) }).match(key).select("id");
    error = updateError;
    if (!error && !changed?.length) ({ error } = await supabase.from("allocations").insert({ ...key, hours: round(hours) }));
  }
  if (error) {
    console.error("saveSprintHours:", error.message);
    return { error: tr(SAVE_ERROR) };
  }
  revalidatePath("/allokering");
  return {};
}
