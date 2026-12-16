"use server";

import { getT } from "@/lib/locale";
import { CLAUDE_FEATURES, type ClaudeFeature } from "@/lib/claudeFeatures";
import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getDailyHours, getHalfDayBeforeHoliday, getReminderSettings } from "@/lib/settings";
import { isHolidayEve, isWorkday } from "@/lib/holidays";

type Result = { error?: string };

async function requireUser() {
  const supabase = await createClient();
  const data = await getAuth();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/** Sparar när (och om) påminnelsen om tidrapportering ska gå ut. */
export async function saveReminder(enabled: boolean, time: string): Promise<Result> {
  const tr = await getT();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: tr("Välj en tid, t.ex. 16:30.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("user_settings")
    .upsert({ user_id: user.id, reminder_enabled: enabled, reminder_time: time, updated_at: new Date().toISOString() });
  if (error) return { error: tr("Inställningen kunde inte sparas.") };
  revalidatePath("/", "layout");
  return {};
}

/** Admin: hur många timmar en arbetsvecka är (styr dagstapeln, påminnelsen och flex). */
export async function saveWeeklyHours(hours: number): Promise<Result> {
  const tr = await getT();
  if (!Number.isFinite(hours) || hours <= 0 || hours > 80) return { error: tr("Ange mellan 1 och 80 timmar.") };
  if (Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-6) return { error: tr("Ange timmar i kvartar, t.ex. 37,5 eller 40.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("app_settings")
    .update({ weekly_hours: hours, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id");
  if (error) return { error: tr("Inställningen kunde inte sparas.") };
  if (!data?.length) return { error: tr("Bara admin kan ändra arbetstiden.") };
  revalidatePath("/", "layout");
  return {};
}

/** Admin: ledig halvdag innan röd dag – halva dagen fylls då i automatiskt. */
export async function saveHalfDayBeforeHoliday(enabled: boolean): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("app_settings")
    .update({ half_day_before_holiday: enabled, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id");
  if (error) return { error: tr("Inställningen kunde inte sparas.") };
  if (!data?.length) return { error: tr("Bara admin kan ändra den här inställningen.") };
  revalidatePath("/", "layout");
  return {};
}

/** Admin: månaden då ny semesterperiod börjar (den 1:a). */
export async function saveVacationMonth(month: number): Promise<Result> {
  const tr = await getT();
  if (!Number.isInteger(month) || month < 1 || month > 12) return { error: tr("Välj en månad.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("app_settings")
    .update({ vacation_year_start_month: month, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id");
  if (error) return { error: tr("Inställningen kunde inte sparas.") };
  if (!data?.length) return { error: tr("Bara admin kan ändra semesterperioden.") };
  revalidatePath("/", "layout");
  return {};
}

/** Behöver den inloggade påminnas idag? Används av påminnelsen i webbläsaren. */
export async function getReminderStatus(dateISO: string): Promise<{
  enabled: boolean;
  time: string;
  required: number;
  logged: number;
}> {
  const [settings, daily, halfEve] = await Promise.all([getReminderSettings(), getDailyHours(), getHalfDayBeforeHoliday()]);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateISO);
  // Röda dagar och helger kräver ingen tid, dagen före röd dag kan kräva en halv dag
  const required = validDate && !isWorkday(dateISO) ? 0 : validDate && halfEve && isHolidayEve(dateISO) ? daily / 2 : daily;
  if (!isSupabaseConfigured || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return { ...settings, required, logged: 0 };
  }
  const { supabase, user } = await requireUser();
  const [{ data }, { data: away }] = await Promise.all([
    supabase.from("time_entries").select("hours").eq("user_id", user.id).eq("date", dateISO).eq("status", "approved"),
    supabase
      .from("absence_requests")
      .select("hours_per_day")
      .eq("user_id", user.id)
      .neq("status", "rejected")
      .lte("start_date", dateISO)
      .gte("end_date", dateISO),
  ]);
  const logged = (data ?? []).reduce((s, e) => s + Number(e.hours), 0);
  // Ledig eller sjuk den dagen = mindre (eller ingen) tid att registrera
  const awayHours = (away ?? []).reduce((s, a) => s + (a.hours_per_day == null ? required : Number(a.hours_per_day)), 0);
  return { ...settings, required: Math.max(0, required - awayHours), logged };
}

/** Admin: slår av eller på en Claude-funktion för hela teamet (sidan Funktioner). */
export async function saveClaudeFeature(feature: ClaudeFeature, enabled: boolean): Promise<Result> {
  const tr = await getT();
  if (!CLAUDE_FEATURES.some((f) => f.key === feature) || typeof enabled !== "boolean") return { error: tr("Okänd funktion.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const { supabase } = await requireUser();
  const { data: row } = await supabase.from("app_settings").select("claude_features").eq("id", 1).maybeSingle();
  const current = row?.claude_features && typeof row.claude_features === "object" ? (row.claude_features as Record<string, boolean>) : {};
  const next = { ...current };
  if (enabled) delete next[feature];
  else next[feature] = false;
  const { data, error } = await supabase
    .from("app_settings")
    .update({ claude_features: next, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id");
  if (error) return { error: tr("Inställningen kunde inte sparas.") };
  if (!data?.length) return { error: tr("Bara admin kan ändra den här inställningen.") };
  revalidatePath("/", "layout");
  return {};
}
