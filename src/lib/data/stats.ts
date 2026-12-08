import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, startOfWeek, toISODate } from "@/lib/week";
import { sprintRanges, parse, type SprintRow } from "./allocation";
import { getProjects } from "./projects";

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
export type StatsRow = { id: string; name: string; code: string | null; planned: number; worked: number; subs: StatsSub[] };

/**
 * Per projekt: planerat (estimat på öppna ärenden i sprint eller att göra) och arbetade timmar.
 * Sprintärenden delas lika på sprintens vardagar. Ärenden i "att göra" utan sprint räknas på dagens vecka.
 */
export async function getStats(period: StatsPeriod, personId: string | null, today: Date): Promise<StatsRow[]> {
  const projects = await getProjects({ includePaused: true });
  const rows = new Map<string, StatsRow>(projects.map((p) => [p.id, { id: p.id, name: p.name, code: p.code, planned: 0, worked: 0, subs: [] }]));

  if (!isSupabaseConfigured) {
    const demo: Record<string, [number, number]> = {};
    projects.forEach((p, i) => (demo[p.id] = [[24, 18], [8, 9.5], [16, 12]][i % 3] as [number, number]));
    const factor = period.view === "manad" ? 4 : 1;
    for (const r of rows.values()) {
      [r.planned, r.worked] = (demo[r.id] ?? [0, 0]).map((v) => v * factor) as [number, number];
      if (r.worked > 0) {
        r.subs = [
          { id: `${r.id}-a`, name: "Design", worked: Math.round(r.worked * 0.6 * 100) / 100 },
          { id: `${r.id}-b`, name: "Utveckling", worked: Math.round(r.worked * 0.4 * 100) / 100 },
        ];
      }
    }
    return [...rows.values()];
  }

  const supabase = await createClient();
  let time = supabase.from("time_entries").select("project_id, subproject_id, hours").eq("status", "approved").gte("date", period.from).lte("date", period.to).limit(20000);
  if (personId) time = time.eq("user_id", personId);

  const { data: sprintRows } = await supabase.from("sprints").select("id, project_id, status, starts_on, ends_on").in("status", ["active", "planned"]);
  const sprints = (sprintRows ?? []) as SprintRow[];
  const ranges = sprintRanges(sprints, today);
  let tasks = supabase
    .from("tasks")
    .select("project_id, sprint_id, status, estimate_hours")
    .neq("status", "done")
    .not("project_id", "is", null)
    .not("estimate_hours", "is", null)
    .limit(20000);
  tasks = sprints.length ? tasks.or(`status.eq.todo,sprint_id.in.(${sprints.map((s) => s.id).join(",")})`) : tasks.eq("status", "todo");
  if (personId) tasks = tasks.eq("assignee_id", personId);

  const [{ data: timeRows, error: te }, { data: taskRows, error: ke }, { data: subRows }] = await Promise.all([
    time,
    tasks,
    supabase.from("subprojects").select("id, project_id, name").order("name"),
  ]);
  const subName = new Map((subRows ?? []).map((sp) => [sp.id as string, sp.name as string]));
  if (te) console.error("getStats time:", te.message);
  if (ke) console.error("getStats tasks:", ke.message);

  const from = parse(period.from);
  const to = parse(period.to);
  const get = (id: string) => rows.get(id);

  for (const e of (timeRows ?? []) as { project_id: string | null; subproject_id: string | null; hours: number | string }[]) {
    if (!e.project_id) continue;
    const r = get(e.project_id);
    if (!r) continue;
    const h = Number(e.hours);
    r.worked += h;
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
  for (const t of (taskRows ?? []) as { project_id: string; sprint_id: string | null; estimate_hours: number | string }[]) {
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

export type RevenueRow = { id: string; name: string; code: string | null; hours: number; rate: number | null; amount: number };

/**
 * Intäkter per projekt: godkänd, debiterbar tid × projektets timpris.
 * Tid som inte är debiterbar (eller på ett icke-debiterbart projekt) räknas inte.
 */
export async function getRevenue(period: StatsPeriod, personId: string | null): Promise<RevenueRow[]> {
  const projects = await getProjects({ includePaused: true });
  if (!isSupabaseConfigured) {
    const factor = period.view === "manad" ? 4 : 1;
    return projects
      .filter((p) => p.id !== "internt")
      .map((p, i) => {
        const hours = [18, 9.5, 12][i % 3] * factor;
        return { id: p.id, name: p.name, code: p.code, hours, rate: 1100, amount: hours * 1100 };
      });
  }
  const supabase = await createClient();
  let time = supabase.from("time_entries").select("project_id, hours").eq("status", "approved").eq("billable", true).gte("date", period.from).lte("date", period.to).limit(20000);
  if (personId) time = time.eq("user_id", personId);
  const [{ data: timeRows, error }, { data: rateRows, error: re }] = await Promise.all([time, supabase.from("projects").select("id, hourly_rate, billable")]);
  if (error) console.error("getRevenue time:", error.message);
  if (re) console.error("getRevenue rates:", re.message);
  const info = new Map((rateRows ?? []).map((r) => [r.id as string, { rate: r.hourly_rate == null ? null : Number(r.hourly_rate), billable: r.billable !== false }]));
  const rows = new Map<string, RevenueRow>();
  for (const e of (timeRows ?? []) as { project_id: string | null; hours: number | string }[]) {
    if (!e.project_id) continue;
    const i = info.get(e.project_id);
    const p = projects.find((x) => x.id === e.project_id);
    if (!i?.billable || !p) continue;
    const r = rows.get(p.id) ?? { id: p.id, name: p.name, code: p.code, hours: 0, rate: i.rate, amount: 0 };
    r.hours += Number(e.hours);
    r.amount = r.rate == null ? 0 : r.hours * r.rate;
    rows.set(p.id, r);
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
  const tab: "timmar" | "intakter" = one(sp.fl) === "intakter" ? "intakter" : "timmar";
  return { period: statsPeriod(view, anchor), person: one(sp.person) || null, tab };
}
