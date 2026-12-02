"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getDailyHours, getReminderSettings } from "@/lib/settings";

type Result = { error?: string };

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/** Sparar när (och om) påminnelsen om tidrapportering ska gå ut. */
export async function saveReminder(enabled: boolean, time: string): Promise<Result> {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Välj en tid, t.ex. 16:30." };
  if (!isSupabaseConfigured) return { error: "Demoläge – inget sparas." };
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("user_settings")
    .upsert({ user_id: user.id, reminder_enabled: enabled, reminder_time: time, updated_at: new Date().toISOString() });
  if (error) return { error: "Inställningen kunde inte sparas." };
  revalidatePath("/", "layout");
  return {};
}

/** Admin: hur många timmar som ska registreras per dag. */
export async function saveDailyHours(hours: number): Promise<Result> {
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return { error: "Ange mellan 0 och 24 timmar." };
  if (Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-6) return { error: "Ange timmar i kvartar, t.ex. 7,5 eller 8." };
  if (!isSupabaseConfigured) return { error: "Demoläge – inget sparas." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("app_settings")
    .update({ daily_hours: hours, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id");
  if (error) return { error: "Inställningen kunde inte sparas." };
  if (!data?.length) return { error: "Bara admin kan ändra arbetstiden." };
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
  const [settings, required] = await Promise.all([getReminderSettings(), getDailyHours()]);
  if (!isSupabaseConfigured || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return { ...settings, required, logged: 0 };
  }
  const { supabase, user } = await requireUser();
  const { data } = await supabase.from("time_entries").select("hours").eq("user_id", user.id).eq("date", dateISO).eq("status", "approved");
  const logged = (data ?? []).reduce((s, e) => s + Number(e.hours), 0);
  return { ...settings, required, logged };
}
