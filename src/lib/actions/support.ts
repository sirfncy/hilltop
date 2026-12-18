"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { triageSupportTicket } from "@/lib/supportTriage";
import { getTimeZone } from "@/lib/timezone-server";
import { getT } from "@/lib/locale";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sendEmailsSoon } from "@/lib/email/notifications";
import { SUPPORT_TYPES } from "@/lib/support";
import type { Priority, SupportType } from "@/lib/types";

type Result = { error?: string };

const PRIORITIES: Priority[] = ["low", "medium", "high"];
const DEMO = "Demoläge – inget sparas. Koppla Supabase för att skapa på riktigt.";

async function requireUser() {
  const supabase = await createClient();
  const data = await getAuth();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

function refresh() {
  revalidatePath("/support");
  revalidatePath("/kunder", "layout");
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
  // Vem man är och om kunden har support hämtas samtidigt
  const [{ data: me }, { data: proj }] = await Promise.all([
    supabase.from("profiles").select("user_type").eq("id", user.id).maybeSingle(),
    supabase.from("projects").select("support_enabled").eq("id", input.projectId).maybeSingle(),
  ]);
  if (me?.user_type !== "kund") return { error: tr("Bara kunder kan skicka supportärenden.") };
  if (proj?.support_enabled === false) return { error: tr("Supporten är inte påslagen för den här kunden.") };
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
  // Claude sätter prioritet, projekt och ansvarig i bakgrunden – kunden behöver inte vänta
  const tz = await getTimeZone();
  after(() => triageSupportTicket(id, tz));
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

/** Supportschema: vem som har supporten en vecka (null = ingen, reserven tar den). Bara admin. */
export async function setSupportWeek(weekStart: string, userId: string | null): Promise<Result> {
  const tr = await getT();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStart) || new Date(weekStart + "T12:00:00Z").getUTCDay() !== 1) return { error: tr("Välj en vecka.") };
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  if (!userId) {
    // Att tömma en vecka stoppas inte av databasen med ett fel (noll rader ändras bara) – kolla rollen här
    const { data: me } = await supabase.from("profiles").select("role").eq("id", (await getAuth()).user?.id ?? "").maybeSingle();
    if (me?.role !== "admin") return { error: tr("Bara admin kan ändra supportschemat.") };
  }
  const { error } = userId
    ? await supabase.from("support_weeks").upsert({ week_start: weekStart, user_id: userId }, { onConflict: "week_start" })
    : await supabase.from("support_weeks").delete().eq("week_start", weekStart);
  if (error) return { error: tr("Bara admin kan ändra supportschemat.") };
  revalidatePath("/support");
  return {};
}

/** Admin: svarstider per prioritet (timmar) och reservperson. */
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
