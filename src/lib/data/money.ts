/**
 * Timpris och budget för projekt och subprojekt. Kolumnerna går inte att läsa direkt – databasen lämnar
 * bara ut dem via project_money/subproject_money, som aldrig svarar kunder. Beloppen ges bara till admin
 * och projektledare (kundens egen, eller rollen projektledare hos en kund man är med i). Övrig personal
 * får null – utom timpriset 0, som bara säger att tiden inte debiteras ("Ej deb.").
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type ProjectMoney = { hourly_rate: number | null; budget: number | null; budget_amount: number | null; budget_hours: number | null };
/** non_billable: gällande timpris (eget eller kundens) är 0 kr. Sätts även när beloppen är dolda. */
export type SubprojectMoney = { hourly_rate: number | null; budget: number | null; non_billable: boolean | null };

const num = (v: unknown) => (v == null ? null : Number(v));

/** Timpris och budget per projekt-id. Utan ids: alla projekt du får se. */
export async function projectMoney(supabase: SupabaseClient, ids?: string[]): Promise<Map<string, ProjectMoney>> {
  if (ids && ids.length === 0) return new Map();
  const { data, error } = await supabase.rpc("project_money", ids ? { p_ids: ids } : {});
  // Utan timpriser blir intäkter och fakturor 0 kr utan att något syns – visa hellre felet
  if (error) {
    console.error("projectMoney:", error.message);
    throw new Error("Timpriserna kunde inte hämtas.");
  }
  return new Map(
    ((data ?? []) as Record<string, unknown>[]).map((r) => [
      r.id as string,
      { hourly_rate: num(r.hourly_rate), budget: num(r.budget), budget_amount: num(r.budget_amount), budget_hours: num(r.budget_hours) },
    ]),
  );
}

/** Timpris och budget per subprojekt-id. Utan ids: alla subprojekt du får se. */
export async function subprojectMoney(supabase: SupabaseClient, ids?: string[]): Promise<Map<string, SubprojectMoney>> {
  if (ids && ids.length === 0) return new Map();
  const { data, error } = await supabase.rpc("subproject_money", ids ? { p_ids: ids } : {});
  if (error) {
    console.error("subprojectMoney:", error.message);
    throw new Error("Timpriserna kunde inte hämtas.");
  }
  return new Map(((data ?? []) as Record<string, unknown>[]).map((r) => [r.id as string, { hourly_rate: num(r.hourly_rate), budget: num(r.budget), non_billable: typeof r.non_billable === "boolean" ? r.non_billable : null }]));
}
