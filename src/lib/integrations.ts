import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/** Funktioner som går att slå av och på under Inställningar → Integrationer. Allt är på från början. */
export const FEATURES = [
  "calendar_week",
  "calendar_time",
  "calendar_busy",
  "inbox_mail",
  "inbox_invites",
  "claude_time",
  "claude_tasks",
  "claude_day_summary",
] as const;
export type Feature = (typeof FEATURES)[number];
export type FeaturePrefs = Partial<Record<Feature, boolean>>;

/** Den inloggades val. */
export async function getFeaturePrefs(): Promise<FeaturePrefs> {
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("user_settings").select("integrations").maybeSingle();
  return (data?.integrations as FeaturePrefs | null) ?? {};
}

/** Är funktionen på för den inloggade? */
export async function featureOn(feature: Feature): Promise<boolean> {
  return (await getFeaturePrefs())[feature] ?? true;
}
