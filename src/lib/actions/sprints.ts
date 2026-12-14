"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getT } from "@/lib/locale";
import { getCurrentProfile } from "@/lib/auth";

type Result = { error?: string };

function refresh() {
  revalidatePath("/braden");
  revalidatePath("/projekt", "layout");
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
