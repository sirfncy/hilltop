import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, startOfWeek, toISODate } from "@/lib/week";
import { sprintRanges, parse, type SprintRow } from "./allocation";
import { getProjects } from "./projects";
import { fetchAll } from "@/lib/supabase/fetchAll";

type TimeRow = { project_id: string | null; subproject_id: string | null; hours: number | string; billable: boolean | null };
type TaskRow = { project_id: string; sprint_id: string | null; status: string; estimate_hours: number | string };

export type StatsPeriod = { view: "vecka" | "manad"; from: string; to: string; prev: string; next: string };

/** Period (vecka mån–sön eller kalendermånad) runt ett datum. */
export function statsPeriod(view: "vecka" | "manad", anchor: Date): StatsPeriod {
  if (view === "vecka") {
    const start = startOfWeek(anchor);
    return { view, from: toISODate(start), to: toISODate(addDays(start, 6)), prev: toISODate(addDays(start, -7)), next: toISODate(addDays(start, 7)) };
  }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1, 12);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0, 12);
  return {
    view,
    from: toISODate(first),
    to: toISODate(last),
    prev: toISODate(new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1, 12)),
    next: toISODate(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1, 12)),
  };
}

export type StatsSub = { id: string; name: string; worked: number };
export type StatsRow = {
  id: string;
  name: string;
  code: string | null;
  planned: number;
  worked: number;
  amount: number;
  subs: StatsSub[];
  /** Budget i kr (null = ingen satt) */
  budget: number | null;
  /** All debiterad intäkt sedan starten – oavsett vald period. Jämförs mot budget. */
  totalAmount: number;
};

/**
 * Per projekt: planerat (estimat på öppna ärenden i sprint eller att göra) och arbetade timmar.
 * Sprintärenden delas lika på sprintens vardagar. Ärenden i "att göra" utan sprint räknas på dagens vecka.
 */
export async function getStats(period: StatsPeriod, personId: string | null, today: Date): Promise<StatsRow[]> {
  const projects = await getProjects(true);
  const rows = new Map<string, StatsRow>(
    projects.map((p) => [p.id, { id: p.id, name: p.name, code: p.code, planned: 0, worked: 0, amount: 0, subs: [], budget: null, totalAmount: 0 }]),
  );

  if (!isSupabaseConfigured) {
    const demo: Record<string, [number, number]> = {};
    projects.forEach((p, i) => (demo[p.id] = [[24, 18], [8, 9.5], [16, 12]][i % 3] as [number, number]));
    const factor = period.view === "manad" ? 4 : 1;
    // Demoläge: Kund AB har en budget och ligger redan över den, för att visa hur det ser ut
    const demoBudget: Record<string, number> = { webb: 180000 };
    const demoTotal: Record<string, number> = { webb: 213400, app: 61200, internt: 0, bank: 38500, brand: 24600, arkiv: 3200 };
    for (const r of rows.values()) {
      [r.planned, r.worked] = (demo[r.id] ?? [0, 0]).map((v) => v * factor) as [number, number];
      r.amount = r.id === "internt" ? 0 : r.worked * 1100;
      r.budget = demoBudget[r.id] ?? null;
      r.totalAmount = demoTotal[r.id] ?? r.amount;
      // Demoläge: bara Kund AB har delprojekt
      if (r.id === "webb" && r.worked > 0) {
        r.subs = [
          { id: "demo-sub-1", name: "Ny webbplats", worked: Math.round(r.worked * 0.7 * 100) / 100 },
          { id: "demo-sub-2", name: "Retainer", worked: Math.round(r.worked * 0.3 * 100) / 100 },
        ];
      }
    }
    return [...rows.values()];
  }

  const supabase = await createClient();
  // Hämtas sida för sida – annars kapas det vid Supabases tak på ~1000 rader och summorna blir för låga
  const time = fetchAll<TimeRow>((from, to) => {
    let q = supabase.from("time_entries").select("project_id, subproject_id, hours, billable").eq("status", "approved").gte("date", period.from).lte("date", period.to);
    if (personId) q = q.eq("user_id", personId);
    return q.order("id").range(from, to);
  });

  const { data: sprintRows } = await supabase.from("sprints").select("id, project_id, status, starts_on, ends_on").in("status", ["active", "planned"]);
  const sprints = (sprintRows ?? []) as SprintRow[];
  const ranges = sprintRanges(sprints, today);
  const tasks = fetchAll<TaskRow>((from, to) => {
    let q = supabase
      .from("tasks")
      .select("project_id, sprint_id, status, estimate_hours")
      .neq("status", "done")
      .not("project_id", "is", null)
      .not("estimate_hours", "is", null);
    q = sprints.length ? q.or(`status.eq.todo,sprint_id.in.(${sprints.map((s) => s.id).join(",")})`) : q.eq("status", "todo");
    if (personId) q = q.eq("assignee_id", personId);
    return q.order("id").range(from, to);
  });

  // All debiterad tid sedan starten (oavsett period) – för att jämföra mot projektets budget
  const allTime = fetchAll<TimeRow>((from, to) =>
    supabase.from("time_entries").select("project_id, subproject_id, hours, billable").eq("status", "approved").eq("billable", true).order("id").range(from, to),
  );

  const [{ data: timeRows, error: te }, { data: taskRows, error: ke }, { data: subRows }, { data: rateRows }, { data: allTimeRows }] = await Promise.all([
    time,
    tasks,
    supabase.from("subprojects").select("id, project_id, name, hourly_rate").order("name"),
    supabase.from("projects").select("id, hourly_rate, billable, budget"),
    allTime,
  ]);
  // Intäkt = godkänd debiterbar tid × projektets timpris (inget pris eller ej debiterbart projekt = 0).
  // Har delprojektet ett eget timpris används det i stället (0 kr = aldrig fakturerat).
  const rates = new Map((rateRows ?? []).map((r) => [r.id as string, r.billable !== false && r.hourly_rate != null ? Number(r.hourly_rate) : 0]));
  const subRate = new Map((subRows ?? []).filter((sp) => sp.hourly_rate != null).map((sp) => [sp.id as string, Number(sp.hourly_rate)]));
  const subName = new Map((subRows ?? []).map((sp) => [sp.id as string, sp.name as string]));
  const budgets = new Map((rateRows ?? []).map((r) => [r.id as string, (r as { budget?: number | null }).budget == null ? null : Number((r as { budget?: number | null }).budget)]));
  if (te) console.error("getStats time:", te.message);
  if (ke) console.error("getStats tasks:", ke.message);

  for (const r of rows.values()) r.budget = budgets.get(r.id) ?? null;
  for (const e of allTimeRows) {
    if (!e.project_id) continue;
    const r = rows.get(e.project_id);
    if (!r) continue;
    const subRateOverride = e.subproject_id ? subRate.get(e.subproject_id) : undefined;
    r.totalAmount += Number(e.hours) * (subRateOverride ?? rates.get(e.project_id) ?? 0);
  }

  const from = parse(period.from);
  const to = parse(period.to);
  const get = (id: string) => rows.get(id);

  for (const e of timeRows) {
    if (!e.project_id) continue;
    const r = get(e.project_id);
    if (!r) continue;
    const h = Number(e.hours);
    r.worked += h;
    const subRateOverride = e.subproject_id ? subRate.get(e.subproject_id) : undefined;
    if (e.billable) r.amount += h * (subRateOverride ?? rates.get(e.project_id) ?? 0);
    const subId = e.subproject_id && subName.has(e.subproject_id) ? e.subproject_id : null;
    if (subId) {
      const sub = r.subs.find((x) => x.id === subId);
      if (sub) sub.worked += h;
      else r.subs.push({ id: subId, name: subName.get(subId)!, worked: h });
    }
  }
  for (const r of rows.values()) {
    // Tid utan delprojekt visas som egen rad så att summan stämmer
    const inSubs = r.subs.reduce((s, x) => s + x.worked, 0);
    if (r.subs.length && r.worked - inSubs > 0.001) r.subs.push({ id: `${r.id}-none`, name: "Utan delprojekt", worked: r.worked - inSubs });
    r.subs.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  }
  const todayISO = toISODate(today);
  for (const t of taskRows) {
    const r = get(t.project_id);
    const hours = Number(t.estimate_hours);
    if (!r || !(hours > 0)) continue;
    const range = t.sprint_id ? ranges.get(t.sprint_id) : undefined;
    if (!range) {
      // Utan sprint: räknas den dag det är idag
      if (todayISO >= period.from && todayISO <= period.to) r.planned += hours;
      continue;
    }
    const days: Date[] = [];
    for (let d = new Date(range.from); d <= range.to; d = addDays(d, 1)) if (d.getDay() !== 0 && d.getDay() !== 6) days.push(d);
    if (!days.length) {
      if (range.from >= from && range.from <= to) r.planned += hours;
      continue;
    }
    const inPeriod = days.filter((d) => d >= from && d <= to).length;
    r.planned += (hours * inPeriod) / days.length;
  }
  return [...rows.values()];
}

/** Rader som har något att visa, störst först. */
export const visibleRows = (rows: StatsRow[]) => rows.filter((r) => r.planned > 0 || r.worked > 0).sort((a, b) => b.worked + b.planned - (a.worked + a.planned));

/** Läser vy, datum och person ur adressen (delas av sidan och CSV-exporten). */
export function parseStatsParams(sp: { vy?: string | string[]; d?: string | string[]; person?: string | string[]; fl?: string | string[] }, today: Date) {
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const view = one(sp.vy) === "manad" ? "manad" : "vecka";
  const d = one(sp.d);
  const anchor = d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T12:00`).getTime()) ? new Date(`${d}T12:00`) : today;
  return { period: statsPeriod(view, anchor), person: one(sp.person) || null };
}
