"use server";

import { revalidatePath } from "next/cache";
import { getT } from "@/lib/locale";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sendEmailsSoon } from "@/lib/email/notifications";
import { SUPPORT_TYPES } from "@/lib/support";
import type { Priority, SupportType } from "@/lib/types";

type Result = { error?: string };

const PRIORITIES: Priority[] = ["low", "medium", "high"];
const DEMO = "Demoläge – inget sparas. Koppla Supabase för att skapa på riktigt.";

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

function refresh() {
  revalidatePath("/support");
  revalidatePath("/projekt", "layout");
}

export type NewSupportTicket = {
  projectId: string;
  type: SupportType;
  title: string;
  description: string;
  priority: Priority;
  url?: string;
};

/**
 * Skapar ett supportärende (bara kunder). Databasen sätter måltid (SLA), ansvarig (den som har supporten),
 * lägger det på projektets aktiva bräde och skickar notiser/mejl.
 */
export async function createSupportTicket(input: NewSupportTicket): Promise<Result & { id?: string; key?: string | null }> {
  const tr = await getT();
  const title = input.title.trim();
  const description = input.description.trim();
  const url = input.url?.trim() || null;
  if (!input.projectId) return { error: tr("Välj vilken kund ärendet gäller.") };
  if (!SUPPORT_TYPES.some((t) => t.key === input.type)) return { error: tr("Välj vad ärendet gäller.") };
  if (!title) return { error: tr("Skriv en rubrik.") };
  if (title.length > 200) return { error: tr("Rubriken får vara högst 200 tecken.") };
  if (!description) return { error: tr("Beskriv vad som har hänt.") };
  if (description.length > 10000) return { error: tr("Beskrivningen är för lång.") };
  if (!PRIORITIES.includes(input.priority)) return { error: tr("Välj en prioritet.") };
  if (url && (!/^https?:\/\/\S+$/.test(url) || url.length > 2000)) return { error: tr("Länken ska börja med https://") };
  if (!isSupabaseConfigured) return { error: tr(DEMO) };

  const { supabase, user } = await requireUser();
  const { data: me } = await supabase.from("profiles").select("user_type").eq("id", user.id).maybeSingle();
  if (me?.user_type !== "kund") return { error: tr("Bara kunder kan skicka supportärenden.") };
  const id = crypto.randomUUID();
  const { error } = await supabase.from("tasks").insert({
    id,
    title,
    description,
    project_id: input.projectId,
    priority: input.priority,
    status: "todo",
    is_support: true,
    support_type: input.type,
    support_url: url,
    created_by: user.id,
  });
  if (error) {
    console.error("createSupportTicket:", error.message);
    return { error: tr("Ärendet kunde inte skickas. Försök igen.") };
  }
  const { data: row } = await supabase.from("tasks").select("number, projects(code)").eq("id", id).maybeSingle();
  const code = (row?.projects as unknown as { code: string | null } | null)?.code;
  sendEmailsSoon();
  refresh();
  return { id, key: code && row?.number ? `${code}-${row.number}` : null };
}

/** Byter typ på ett supportärende (bara anställda – databasen stoppar kunder). */
export async function setSupportType(taskId: string, type: SupportType): Promise<Result> {
  const tr = await getT();
  if (!SUPPORT_TYPES.some((t) => t.key === type)) return { error: tr("Okänd typ.") };
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("tasks").update({ support_type: type }).eq("id", taskId).eq("is_support", true).select("id");
  if (error || !data?.length) return { error: tr("Typen kunde inte sparas.") };
  refresh();
  return {};
}

/** Supportschema: vem som har supporten en vecka (null = ingen, reserven tar den). Alla medarbetare. */
export async function setSupportWeek(weekStart: string, userId: string | null): Promise<Result> {
  const tr = await getT();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || new Date(weekStart + "T12:00:00Z").getUTCDay() !== 1) return { error: tr("Välj en vecka.") };
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { error } = userId
    ? await supabase.from("support_weeks").upsert({ week_start: weekStart, user_id: userId }, { onConflict: "week_start" })
    : await supabase.from("support_weeks").delete().eq("week_start", weekStart);
  if (error) return { error: tr("Schemat kunde inte sparas.") };
  revalidatePath("/support");
  return {};
}

/** Reserven: tar supporten veckor där ingen är vald. Alla medarbetare får ändra. */
export async function setSupportFallback(userId: string): Promise<Result> {
  const tr = await getT();
  if (!userId) return { error: tr("Välj en person.") };
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("set_support_fallback", { p_user: userId });
  if (error) return { error: tr("Reserven kunde inte sparas.") };
  revalidatePath("/support");
  return {};
}

/** Admin: svarstider per prioritet (timmar). */
export async function updateSupportSettings(patch: { sla_hours?: Record<Priority, number>; fallback_user_id?: string | null }): Promise<Result> {
  const tr = await getT();
  if (patch.sla_hours) {
    for (const p of PRIORITIES) {
      const h = patch.sla_hours[p];
      if (!Number.isInteger(h) || h < 1 || h > 24 * 60) return { error: tr("Ange svarstiden i hela timmar, 1–1440.") };
    }
  }
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("support_settings")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", true)
    .select("id");
  if (error || !data?.length) return { error: tr("Bara admin kan ändra supportinställningarna.") };
  revalidatePath("/support");
  return {};
}

/** Kundens betyg (1–5) på ett löst ärende, med valfri kommentar. */
export async function rateSupportTicket(taskId: string, score: number, comment = ""): Promise<Result> {
  const tr = await getT();
  if (!Number.isInteger(score) || score < 1 || score > 5) return { error: tr("Välj ett betyg.") };
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("rate_support_task", { p_task: taskId, p_score: score, p_comment: comment });
  if (error) return { error: tr("Betyget kunde inte sparas.") };
  refresh();
  return {};
}
