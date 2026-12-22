import { createClient } from "@/lib/supabase/server";
import { projectMoney, subprojectMoney } from "@/lib/data/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, startOfWeek, toISODate } from "@/lib/week";
import { sprintRanges, parse, type SprintRow } from "./allocation";
import { getProjects } from "./projects";
import { fetchAll, fetchIn } from "@/lib/supabase/fetchAll";
import { invoicedAmounts, type InvoicedEntry, type InvoicedInvoice, type InvoicedRow } from "./invoicedAmounts";
import { getBillingStart } from "./billing";

type TimeRow = { project_id: string | null; subproject_id: string | null; hours: number | string; billable: boolean | null };
type PeriodTimeRow = TimeRow & {
  id: string;
  date: string;
  invoice_id: string | null;
  invoice_hours: number | string | null;
  invoices: { status: string; project_id: string | null; period_end: string | null; grouping: string } | null;
};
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

export type StatsSub = {
  id: string;
  name: string;
  worked: number;
  /** Projektets budget i kr (null = ingen satt) och all debiterad intäkt sedan starten */
  budget?: { amount: number; spent: number } | null;
};
export type StatsRow = {
  id: string;
  name: string;
  code: string | null;
  planned: number;
  worked: number;
  /** Debiterbara timmar (debiterbar tid på debiterbart projekt, inte delprojekt med 0 kr) */
  billable: number;
  amount: number;
  /** Belopp på godkända/skickade fakturor (fakturans egna rader, fördelade på dagarna arbetet gjordes) */
  invoiced: number;
  /** Debiterbar tid som ännu inte är på en godkänd faktura (kr). Tid före faktureringens start räknas inte. */
  uninvoiced: number;
  subs: StatsSub[];
};

/**
 * Per projekt: planerat (estimat på öppna ärenden i sprint eller att göra) och arbetade timmar.
 * Sprintärenden delas lika på sprintens vardagar. Ärenden i "att göra" utan sprint räknas på dagens vecka.
 */
export async function getStats(period: StatsPeriod, personId: string | null, today: Date): Promise<StatsRow[]> {
  // Allt startas på en gång: projektlistan och databasfrågorna väntar inte på varandra
  const queries = isSupabaseConfigured ? statsQueries(period, personId) : null;
  queries?.catch(() => {});
  const [projects, billingStart] = await Promise.all([getProjects(true), getBillingStart()]);
  const rows = new Map<string, StatsRow>(
    projects.map((p) => [p.id, { id: p.id, name: p.name, code: p.code, planned: 0, worked: 0, billable: 0, amount: 0, invoiced: 0, uninvoiced: 0, subs: [] }]),
  );

  if (!isSupabaseConfigured) {
    const demo: Record<string, [number, number]> = {};
    projects.forEach((p, i) => (demo[p.id] = [[24, 18], [8, 9.5], [16, 12]][i % 3] as [number, number]));
    const factor = period.view === "manad" ? 4 : 1;
    for (const r of rows.values()) {
      [r.planned, r.worked] = (demo[r.id] ?? [0, 0]).map((v) => v * factor) as [number, number];
      r.amount = r.id === "internt" ? 0 : r.worked * 1100;
      r.billable = r.id === "internt" ? 0 : Math.round(r.worked * 0.9 * 100) / 100;
      // Demoläge: ungefär två tredjedelar är fakturerat, resten väntar (bara efter faktureringens start)
      if (period.to >= billingStart) {
        r.invoiced = Math.round(r.amount * 0.65);
        r.uninvoiced = r.amount - r.invoiced;
      }
      // Demoläge: bara Kund AB har delprojekt
      if (r.id === "webb" && r.worked > 0) {
        r.subs = [
          // Demoläge: Ny webbplats har en budget och ligger redan över den, för att visa hur det ser ut
          { id: "demo-sub-1", name: "Ny webbplats", worked: Math.round(r.worked * 0.7 * 100) / 100, budget: { amount: 180000, spent: 213400 } },
          { id: "demo-sub-2", name: "Retainer", worked: Math.round(r.worked * 0.3 * 100) / 100 },
        ];
      }
    }
    return [...rows.values()];
  }

  const { timeRows, te, taskRows, ke, ae, pe, sprints, subRows, rateRows, allTimeRows, invoiced } = await queries!;
  const ranges = sprintRanges(sprints, today);
  // Tid på ett utkast räknas inte som fakturerad än. Fakturor man inte får se (andra projektledares kunder)
  // kommer tillbaka utan status – de har passerat granskningen i nästan alla fall och räknas som fakturerade,
  // med dagens timpris eftersom raderna inte går att läsa.
  const drafts = new Set(timeRows.filter((e) => e.invoice_id && e.invoices?.status === "utkast").map((e) => e.invoice_id!));
  // Intäkt = godkänd debiterbar tid × projektets timpris (inget pris eller ej debiterbart projekt = 0).
  // Har delprojektet ett eget timpris används det i stället (0 kr = aldrig fakturerat).
  const rates = new Map((rateRows ?? []).map((r) => [r.id as string, r.billable !== false && r.hourly_rate != null ? Number(r.hourly_rate) : 0]));
  const billableProject = new Set((rateRows ?? []).filter((r) => r.billable !== false).map((r) => r.id as string));
  const subRate = new Map((subRows ?? []).filter((sp) => sp.hourly_rate != null).map((sp) => [sp.id as string, Number(sp.hourly_rate)]));
  const subName = new Map((subRows ?? []).map((sp) => [sp.id as string, sp.name as string]));
  const subBudget = new Map((subRows ?? []).filter((sp) => sp.budget != null).map((sp) => [sp.id as string, Number(sp.budget)]));
  // Hellre en felsida än summor som ser rätt ut men är för låga
  if (te) throw new Error(`getStats time: ${te.message}`);
  if (ke) throw new Error(`getStats tasks: ${ke.message}`);
  if (ae) throw new Error(`getStats budget: ${ae.message}`);
  if (pe) throw new Error(`getStats projects: ${pe.message}`);

  // Debiterat hittills per projekt (delprojekt) som har en budget
  const spent = new Map<string, number>();
  for (const e of allTimeRows) {
    if (!e.project_id || !e.subproject_id || !subBudget.has(e.subproject_id)) continue;
    const subRateOverride = subRate.get(e.subproject_id);
    spent.set(e.subproject_id, (spent.get(e.subproject_id) ?? 0) + Number(e.hours) * (subRateOverride ?? rates.get(e.project_id) ?? 0));
  }
  const budgetOf = (id: string) => (subBudget.has(id) ? { amount: subBudget.get(id)!, spent: spent.get(id) ?? 0 } : null);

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
    const rate = subRateOverride ?? rates.get(e.project_id) ?? 0;
    if (e.billable && billableProject.has(e.project_id) && subRateOverride !== 0) r.billable += h;
    if (e.billable) {
      r.amount += h * rate;
      if (e.invoice_id && !drafts.has(e.invoice_id)) r.invoiced += e.invoices ? (invoiced.byEntry.get(e.id) ?? 0) : Number(e.invoice_hours ?? h) * rate;
      else if (e.date >= billingStart) r.uninvoiced += h * rate;
    }
    const subId = e.subproject_id && subName.has(e.subproject_id) ? e.subproject_id : null;
    if (subId) {
      const sub = r.subs.find((x) => x.id === subId);
      if (sub) sub.worked += h;
      else r.subs.push({ id: subId, name: subName.get(subId)!, worked: h, budget: budgetOf(subId) });
    }
  }
  // Fakturor utan tid (t.ex. fastpris) hör inte till någon person
  if (!personId) {
    for (const x of invoiced.withoutTime) {
      const r = x.project_id ? get(x.project_id) : undefined;
      if (r && x.date && x.date >= period.from && x.date <= period.to) r.invoiced += x.amount;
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

/** Statistikens databasfrågor – alla körs samtidigt. */
async function statsQueries(period: StatsPeriod, personId: string | null) {
  const supabase = await createClient();
  // Hämtas sida för sida – annars kapas det vid Supabases tak på ~1000 rader och summorna blir för låga.
  // Fakturans status följer med i samma fråga.
  const time = fetchAll<PeriodTimeRow>((from, to) => {
    let q = supabase
      .from("time_entries")
      .select("id, project_id, subproject_id, hours, billable, date, invoice_id, invoice_hours, invoices(status, project_id, period_end, grouping)")
      .eq("status", "approved")
      .gte("date", period.from)
      .lte("date", period.to);
    if (personId) q = q.eq("user_id", personId);
    return q.order("id").range(from, to) as unknown as PromiseLike<{ data: PeriodTimeRow[] | null; error: { message: string } | null }>;
  });
  const invoicedQ = invoicedInPeriod(supabase, period, time);
  invoicedQ.catch(() => {});
  const sprintsQ = supabase.from("sprints").select("id, project_id, status, starts_on, ends_on").in("status", ["active", "planned"]);
  // Öppna ärenden i "att göra" eller i en sprint. Sprintarna filtreras här nedan i stället för i frågan,
  // så att den inte behöver vänta på sprintlistan.
  const tasks = fetchAll<TaskRow>((from, to) => {
    let q = supabase
      .from("tasks")
      .select("project_id, sprint_id, status, estimate_hours")
      .neq("status", "done")
      .not("project_id", "is", null)
      .not("estimate_hours", "is", null)
      .or("status.eq.todo,sprint_id.not.is.null");
    if (personId) q = q.eq("assignee_id", personId);
    return q.order("id").range(from, to);
  });
  // Timpris och budget kommer via project_money/subproject_money (kolumnerna går inte att läsa direkt)
  const subs = Promise.all([supabase.from("subprojects").select("id, project_id, name").order("name"), subprojectMoney(supabase)]).then(([{ data, error }, money]) => ({
    error,
    data: (data ?? []).map((sp) => ({ ...sp, hourly_rate: money.get(sp.id)?.hourly_rate ?? null, budget: money.get(sp.id)?.budget ?? null })),
  }));
  // All debiterad tid sedan starten (oavsett period) – för att jämföra mot budget. Bara för projekt som har en budget.
  const allTime = subs.then(({ data }) => {
    const budgeted = (data ?? []).filter((sp) => sp.budget != null).map((sp) => sp.id as string);
    if (!budgeted.length) return { data: [] as TimeRow[], error: null };
    return fetchAll<TimeRow>((from, to) =>
      supabase.from("time_entries").select("project_id, subproject_id, hours, billable").eq("status", "approved").eq("billable", true).in("subproject_id", budgeted).order("id").range(from, to),
    );
  });
  const [{ data: timeRows, error: te }, { data: allTasks, error: ke }, { data: sprintRows, error: se }, { data: subRows, error: ue }, { data: rateRows, error: pe }, { data: allTimeRows, error: ae }, invoiced] = await Promise.all([
    time,
    tasks,
    sprintsQ,
    subs,
    Promise.all([supabase.from("projects").select("id, billable"), projectMoney(supabase)]).then(([{ data, error }, money]) => ({
      error,
      data: (data ?? []).map((p) => ({ ...p, hourly_rate: money.get(p.id)?.hourly_rate ?? null })),
    })),
    allTime,
    invoicedQ,
  ]);
  if (se) throw new Error(`getStats sprints: ${se.message}`);
  if (ue) throw new Error(`getStats subprojects: ${ue.message}`);
  const sprints = (sprintRows ?? []) as SprintRow[];
  const open = new Set(sprints.map((sp) => sp.id));
  const taskRows = allTasks.filter((t) => t.status === "todo" || (t.sprint_id && open.has(t.sprint_id)));
  return { timeRows, te, taskRows, ke, ae, pe, sprints, subRows, rateRows, allTimeRows, invoiced };
}

/** Beloppen på fakturorna som rör perioden: de som har tid i den, och de vars period slutar i den. Aldrig utkast. */
async function invoicedInPeriod(supabase: Awaited<ReturnType<typeof createClient>>, period: StatsPeriod, time: Promise<{ data: PeriodTimeRow[] }>) {
  type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
  const [{ data: timeRows }, ending] = await Promise.all([
    time,
    fetchAll<InvoicedInvoice>((from, to) =>
      supabase.from("invoices").select("id, project_id, period_end, grouping").neq("status", "utkast").gte("period_end", period.from).lte("period_end", period.to).order("id").range(from, to),
    ),
  ]);
  if (ending.error) throw new Error(`getStats invoices: ${ending.error.message}`);
  const invoices = new Map(ending.data.map((i) => [i.id, i]));
  for (const e of timeRows) if (e.invoice_id && e.invoices && e.invoices.status !== "utkast") invoices.set(e.invoice_id, { id: e.invoice_id, ...e.invoices });
  const ids = [...invoices.keys()];
  const [rows, entries] = await Promise.all([
    fetchIn(ids, (chunk) =>
      fetchAll<InvoicedRow>((from, to) =>
        supabase.from("invoice_rows").select("invoice_id, kind, quantity, unit_price, subproject_id, work_type_id, user_id").in("invoice_id", chunk).order("id").range(from, to),
      ),
    ),
    fetchIn(ids, (chunk) =>
      fetchAll<InvoicedEntry>(
        (from, to) => supabase.from("time_entries").select("id, invoice_id, hours, invoice_hours, subproject_id, work_type_id, user_id").in("invoice_id", chunk).order("id").range(from, to) as Page<InvoicedEntry>,
      ),
    ),
  ]);
  if (rows.error) throw new Error(`getStats invoice rows: ${rows.error.message}`);
  if (entries.error) throw new Error(`getStats invoice time: ${entries.error.message}`);
  return invoicedAmounts([...invoices.values()], rows.data, entries.data);
}

/** Månaden (YYYY-MM) som perioden faktureras i – för länken till Fakturering. */
export const billingMonthOf = (period: StatsPeriod) => period.to.slice(0, 7);

/** Läser vy, datum och person ur adressen (delas av sidan och CSV-exporten). */
export function parseStatsParams(sp: { vy?: string | string[]; d?: string | string[]; person?: string | string[]; fl?: string | string[] }, today: Date) {
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const view = one(sp.vy) === "manad" ? "manad" : "vecka";
  const d = one(sp.d);
  const anchor = d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T12:00`).getTime()) ? new Date(`${d}T12:00`) : today;
  return { period: statsPeriod(view, anchor), person: one(sp.person) || null };
}
