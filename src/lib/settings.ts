import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

type Row = Record<string, unknown>;

/**
 * Appens inställningar (en rad) – hämtas en gång per sidladdning och delas av alla som behöver något
 * ur den (arbetstid, halvdag före röd dag, semesterår …), i stället för en fråga per värde.
 */
export const getAppSettingsRow = cache(async (): Promise<Row | null> => {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("app_settings").select("*").eq("id", 1).maybeSingle();
  return (data as Row | null) ?? null;
});

/** Den inloggades egna inställningar (en rad, RLS ger bara din egen) – en gång per sidladdning. */
export const getUserSettingsRow = cache(async (): Promise<Row | null> => {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("user_settings").select("*").maybeSingle();
  return (data as Row | null) ?? null;
});

export type ReminderSettings = { enabled: boolean; time: string }; // time = "HH:MM"

export const DEFAULT_REMINDER: ReminderSettings = { enabled: true, time: "16:30" };
export const DEFAULT_DAILY_HOURS = 8;

/** Den inloggades påminnelseinställning (standard om inget är sparat). */
export async function getReminderSettings(): Promise<ReminderSettings> {
  if (!isSupabaseConfigured) return DEFAULT_REMINDER;
  const data = await getUserSettingsRow();
  if (!data) return DEFAULT_REMINDER;
  return { enabled: Boolean(data.reminder_enabled), time: String(data.reminder_time).slice(0, 5) };
}

/** Arbetstid per vecka (sätts av admin). Faller tillbaka på dag × 5 om veckan inte finns än. */
export async function getWeeklyHours(): Promise<number> {
  if (!isSupabaseConfigured) return DEFAULT_DAILY_HOURS * 5;
  const data = await getAppSettingsRow();
  if (data?.weekly_hours != null) return Number(data.weekly_hours);
  return data?.daily_hours != null ? Number(data.daily_hours) * 5 : DEFAULT_DAILY_HOURS * 5;
}

/** Är "ledig halvdag innan röd dag" påslaget? (sätts av admin) */
export async function getHalfDayBeforeHoliday(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  return Boolean((await getAppSettingsRow())?.half_day_before_holiday);
}

/** Månaden (1–12) då en ny semesterperiod börjar, den 1:a. Standard april. */
export async function getVacationMonth(): Promise<number> {
  if (!isSupabaseConfigured) return 4;
  const m = Number((await getAppSettingsRow())?.vacation_year_start_month);
  return m >= 1 && m <= 12 ? m : 4;
}

/** Hur många timmar som ska registreras per vardag – veckans arbetstid delat på fem. */
export async function getDailyHours(): Promise<number> {
  return (await getWeeklyHours()) / 5;
}

/** Vilka notistyper du vill ha (true om inget är sparat). */
export async function getNotifyPrefs(): Promise<Record<string, boolean>> {
  if (!isSupabaseConfigured) return {};
  return ((await getUserSettingsRow())?.notify as Record<string, boolean> | null) ?? {};
}

export type EmailPrefs = { enabled: boolean; types: Record<string, boolean> };

/** Dina mejlval: huvudreglage och per notistyp (saknas = på). */
export async function getEmailPrefs(): Promise<EmailPrefs> {
  if (!isSupabaseConfigured) return { enabled: true, types: {} };
  const data = await getUserSettingsRow();
  return { enabled: (data?.email_enabled as boolean | null | undefined) ?? true, types: (data?.email_notify as Record<string, boolean> | null) ?? {} };
}

export type AdminUser = {
  id: string;
  full_name: string | null;
  email: string | null;
  company: string | null;
  user_type: "anstalld" | "kund";
  role: string;
  work_role: string | null;
  active: boolean;
  avatar_url: string | null;
  /** Inbjuden men har inte loggat in än */
  invited: boolean;
  invited_at: string | null;
  /** Senaste inloggning (null = har aldrig loggat in) */
  last_sign_in_at: string | null;
  /** Senast aktiv: senaste inloggningen eller senaste gången sessionen förnyades (ungefär en gång i timmen vid användning) */
  last_active_at: string | null;
  /** Menyval som admin har dolt för personen */
  hidden_nav: string[];
};

/** Alla användare (även inaktiva) – för admin. */
/** Demoläge: några påhittade konton så att sidan Användare går att se */
const DEMO_USERS: AdminUser[] = [
  { id: "demo-admin", full_name: "Admin Andersson", email: "admin@exempel.se", company: null, user_type: "anstalld", role: "admin", work_role: null, active: true, avatar_url: null, invited: false, invited_at: null, last_sign_in_at: "2026-12-14T09:04:00Z", last_active_at: "2026-12-14T09:04:00Z", hidden_nav: [] },
  { id: "demo-anna", full_name: "Anna Berg", email: "anna@exempel.se", company: null, user_type: "anstalld", role: "medarbetare", work_role: null, active: true, avatar_url: null, invited: false, invited_at: null, last_sign_in_at: "2026-12-10T12:35:00Z", last_active_at: "2026-12-10T12:35:00Z", hidden_nav: ["/fakturering"] },
  { id: "demo-kund", full_name: "Karin Kund", email: "karin@kundab.se", company: "Kund AB", user_type: "kund", role: "medarbetare", work_role: null, active: true, avatar_url: null, invited: false, invited_at: null, last_sign_in_at: null, last_active_at: null, hidden_nav: [] },
  { id: "demo-ny", full_name: "Nils Ny", email: "nils@exempel.se", company: null, user_type: "anstalld", role: "medarbetare", work_role: null, active: true, avatar_url: null, invited: true, invited_at: "2026-12-12T08:00:00Z", last_sign_in_at: null, last_active_at: null, hidden_nav: [] },
];

export async function getAllUsers(): Promise<AdminUser[]> {
  if (!isSupabaseConfigured) return DEMO_USERS;
  const supabase = await createClient();
  const columns = "id, full_name, email, company, user_type, role, work_role, active, avatar_url";
  const list = (cols: string) => supabase.from("profiles").select(cols).is("anonymized_at", null).order("active", { ascending: false }).order("full_name");
  const [first, { data: status }] = await Promise.all([list(`${columns}, hidden_nav`), supabase.rpc("admin_user_status")]);
  // Innan databasändringen för menyval är körd finns inte hidden_nav – då hämtas resten som förut
  const { data } = first.error ? await list(columns) : first;
  type Status = { id: string; invited_at: string | null; last_sign_in_at: string | null; last_active_at?: string | null };
  const byId = new Map(((status ?? []) as Status[]).map((s) => [s.id, s]));
  return ((data ?? []) as unknown as (Omit<AdminUser, "invited" | "invited_at" | "last_sign_in_at" | "last_active_at" | "hidden_nav"> & { hidden_nav?: string[] | null })[]).map((u) => {
    const s = byId.get(u.id);
    return { ...u, hidden_nav: u.hidden_nav ?? [], invited: Boolean(s?.invited_at && !s.last_sign_in_at), invited_at: s?.invited_at ?? null, last_sign_in_at: s?.last_sign_in_at ?? null, last_active_at: s?.last_active_at ?? s?.last_sign_in_at ?? null };
  });
}
