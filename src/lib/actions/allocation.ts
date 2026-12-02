"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Result = { error?: string };

/**
 * Sparar blockad tid för en person, ett projekt och en vecka.
 * 0 timmar tar bort blocket.
 */
export async function saveAllocation(userId: string, projectId: string, weekStart: string, hours: number): Promise<Result> {
  if (!userId || !projectId) return { error: "Välj ett projekt." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart)) return { error: "Ogiltig vecka." };
  if (!Number.isFinite(hours) || hours < 0 || hours > 168) return { error: "Ange timmar mellan 0 och 168." };
  if (!isSupabaseConfigured) return { error: "Demoläge – allokeringar sparas inte." };

  const supabase = await createClient();
  const rounded = Math.round(hours * 10) / 10;
  const { error } =
    rounded === 0
      ? await supabase.from("allocations").delete().match({ user_id: userId, project_id: projectId, week_start: weekStart })
      : await supabase
          .from("allocations")
          .upsert({ user_id: userId, project_id: projectId, week_start: weekStart, hours: rounded }, { onConflict: "user_id,project_id,week_start" });

  if (error) {
    console.error("saveAllocation:", error.message);
    return { error: "Det gick inte att spara. Du kan bara planera din egen tid eller projekt du är med i." };
  }
  revalidatePath("/allokering");
  return {};
}
