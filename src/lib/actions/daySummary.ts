"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { summarizeMyDay } from "@/lib/daySummary";
import { getT } from "@/lib/locale";

/** Claudes kommentar om vad du gjort en dag, med förslag på ärenden (ingen tid sparas). */
export async function getDaySummary(dateISO: string) {
  return summarizeMyDay(dateISO);
}

/** Skapar ett ärende som Claude föreslog, tilldelat dig, i projektets första kolumn. */
export async function createSuggestedTask(projectId: string, title: string): Promise<{ error?: string; taskId?: string }> {
  const tr = await getT();
  const clean = title.trim().slice(0, 300);
  if (!clean) return { error: tr("Ärendet behöver en titel.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const { data, error } = await supabase
    .from("tasks")
    .insert({ title: clean, project_id: projectId, assignee_id: auth.user.id, status: "inbox" }) // databasen lägger det i brädets första kolumn
    .select("id")
    .single();
  if (error || !data) return { error: tr("Ärendet kunde inte skapas.") };
  revalidatePath("/tidrapportering");
  revalidatePath("/braden");
  revalidatePath(`/projekt/${projectId}`);
  return { taskId: data.id };
}
