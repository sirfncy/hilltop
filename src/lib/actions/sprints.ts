"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Result = { error?: string };

function refresh() {
  revalidatePath("/braden");
  revalidatePath("/projekt", "layout");
}

/** Felmeddelanden från databasfunktionerna är redan på svenska. */
const message = (error: { message: string }, fallback: string) =>
  /sprint/i.test(error.message) ? error.message : fallback;

/** Startar en sprint (den valda förberedda, annars den äldsta): alla oavslutade ärenden i projektet läggs i den. */
export async function startSprint(projectId: string, name: string, endsOn: string | null, sprintId?: string): Promise<Result> {
  if (!name.trim()) return { error: "Ge sprinten ett namn." };
  if (endsOn && !/^\d{4}-\d{2}-\d{2}$/.test(endsOn)) return { error: "Ogiltigt slutdatum." };
  if (!isSupabaseConfigured) return { error: "Demoläge – sprintar sparas inte." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("start_sprint", { p_project: projectId, p_name: name.trim(), p_ends_on: endsOn, ...(sprintId && { p_sprint: sprintId }) });
  if (error) return { error: message(error, "Sprinten kunde inte startas.") };
  refresh();
  return {};
}

/** Stänger sprinten: klart arkiveras, oavslutat ligger kvar på brädet. */
export async function closeSprint(sprintId: string): Promise<Result> {
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_sprint", { p_sprint: sprintId });
  if (error) return { error: message(error, "Sprinten kunde inte stängas.") };
  refresh();
  return {};
}
