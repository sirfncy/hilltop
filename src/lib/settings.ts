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

/** Vilka notistyper du vill ha (true om inget är sparat). */
export async function getNotifyPrefs(): Promise<Record<string, boolean>> {
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("user_settings").select("notify").maybeSingle();
  return (data?.notify as Record<string, boolean> | null) ?? {};
}

export type AdminUser = {
  id: string;
  full_name: string | null;
  email: string | null;
  company: string | null;
  role: string;
  active: boolean;
  avatar_url: string | null;
  /** Inbjuden men har inte loggat in än */
  invited: boolean;
  invited_at: string | null;
};

/** Alla användare (även inaktiva) – för admin. */
export async function getAllUsers(): Promise<AdminUser[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const [{ data }, { data: status }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, company, role, active, avatar_url").order("active", { ascending: false }).order("full_name"),
    supabase.rpc("admin_user_status"),
  ]);
  type Status = { id: string; invited_at: string | null; last_sign_in_at: string | null };
  const byId = new Map(((status ?? []) as Status[]).map((s) => [s.id, s]));
  return ((data ?? []) as Omit<AdminUser, "invited" | "invited_at">[]).map((u) => {
    const s = byId.get(u.id);
    return { ...u, invited: Boolean(s?.invited_at && !s.last_sign_in_at), invited_at: s?.invited_at ?? null };
  });
}
