import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type ReminderSettings = { enabled: boolean; time: string }; // time = "HH:MM"

export const DEFAULT_REMINDER: ReminderSettings = { enabled: true, time: "16:30" };
export const DEFAULT_DAILY_HOURS = 8;

/** Den inloggades påminnelseinställning (standard om inget är sparat). */
export async function getReminderSettings(): Promise<ReminderSettings> {
  if (!isSupabaseConfigured) return DEFAULT_REMINDER;
  const supabase = await createClient();
  const { data } = await supabase.from("user_settings").select("reminder_enabled, reminder_time").maybeSingle();
  if (!data) return DEFAULT_REMINDER;
  return { enabled: data.reminder_enabled, time: String(data.reminder_time).slice(0, 5) };
}

/** Hur många timmar som ska registreras per dag (sätts av admin). */
export async function getDailyHours(): Promise<number> {
  if (!isSupabaseConfigured) return DEFAULT_DAILY_HOURS;
  const supabase = await createClient();
  const { data } = await supabase.from("app_settings").select("daily_hours").eq("id", 1).maybeSingle();
  return data ? Number(data.daily_hours) : DEFAULT_DAILY_HOURS;
}
