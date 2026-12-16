"use server";

import { revalidatePath } from "next/cache";
import { sendEmailsSoon } from "@/lib/email/notifications";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { AbsenceKind } from "@/lib/absence";
import { getT } from "@/lib/locale";

type Result = { error?: string };
const KINDS: AbsenceKind[] = ["semester", "ledighet", "foraldraledighet", "vab", "sjuk"];
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

async function requireUser() {
  const supabase = await createClient();
  const data = await getAuth();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/**
 * Ansök om semester, ledighet eller föräldraledighet – eller anmäl att du är sjuk eller har VAB
 * (sjuk och VAB godkänns direkt, utan att vänta på admin). hoursPerDay = null betyder hela dagar.
 * Admin får en notis om ansökningar som väntar på beslut.
 */
export async function requestAbsence(input: {
  kind: AbsenceKind;
  startDate: string;
  endDate: string;
  hoursPerDay: number | null;
  note: string;
}): Promise<Result> {
  const tr = await getT();
  if (!KINDS.includes(input.kind)) return { error: tr("Välj typ av frånvaro.") };
  if (!isDate(input.startDate) || !isDate(input.endDate)) return { error: tr("Välj från- och till-datum.") };
  if (input.endDate < input.startDate) return { error: tr("Till-datum kan inte vara före från-datum.") };
  if (input.hoursPerDay != null) {
    const h = input.hoursPerDay;
    if (!Number.isFinite(h) || h <= 0 || h > 24) return { error: tr("Ange timmar per dag, t.ex. 4.") };
    if (Math.abs(h * 4 - Math.round(h * 4)) > 1e-6) return { error: tr("Ange timmar i kvartar, t.ex. 2,5 eller 4.") };
  }
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("absence_requests").insert({
    user_id: user.id,
    kind: input.kind,
    start_date: input.startDate,
    end_date: input.endDate,
    hours_per_day: input.hoursPerDay,
    note: input.note.trim().slice(0, 500) || null,
    status: input.kind === "sjuk" || input.kind === "vab" ? "approved" : "pending",
  });
  if (error) {
    console.error("requestAbsence:", error.message);
    return { error: tr("Ansökan kunde inte skickas.") };
  }
  sendEmailsSoon(); // notisen om frånvaron mejlas direkt
  revalidatePath("/tidrapportering");
  return {};
}

/**
 * Ta bort en egen väntande ansökan, eller en sjuk-/VAB-anmälan (självgodkänd, ingen admin har
 * beslutat om den). Frånvaro som en admin har godkänt eller nekat går inte att ta bort.
 */
export async function cancelAbsence(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("absence_requests").delete().eq("id", id).select("id");
  if (error || !data?.length) return { error: tr("Den kunde inte tas bort – bara väntande, sjuk- och VAB-anmälningar går att ta bort.") };
  sendEmailsSoon(); // notisen om frånvaron mejlas direkt
  revalidatePath("/tidrapportering");
  return {};
}

/** Admin: godkänn eller neka. Vid nekande kan en anledning följa med (den som ansökt ser den i Inbox). */
export async function decideAbsence(id: string, approve: boolean, reason?: string): Promise<Result> {
  if (!isSupabaseConfigured) return {}; // demoläge: beslutet visas men sparas inte
  const tr = await getT();
  const { supabase, user } = await requireUser();
  const note = !approve && reason?.trim() ? reason.trim().slice(0, 500) : null;
  const update = (extra: object) =>
    supabase
      .from("absence_requests")
      .update({ status: approve ? "approved" : "rejected", decided_by: user.id, decided_at: new Date().toISOString(), ...extra })
      .eq("id", id)
      .eq("status", "pending")
      .select("id");
  let { data, error } = await update(note ? { decision_note: note } : {});
  if (error && note) ({ data, error } = await update({})); // innan migrationen för anledning är körd
  if (error) return { error: tr("Beslutet kunde inte sparas.") };
  if (!data?.length) return { error: tr("Bara admin kan besluta om ledighet – eller så är den redan beslutad.") };
  // Din notis om ansökan är nu hanterad
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("absence_id", id).eq("user_id", user.id).is("read_at", null);
  sendEmailsSoon(); // notisen om frånvaron mejlas direkt
  revalidatePath("/tidrapportering");
  revalidatePath("/", "layout"); // uppdaterar Inbox och märket
  return {};
}
