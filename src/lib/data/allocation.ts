import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getDailyHours } from "@/lib/settings";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { DEMO_PEOPLE } from "./people";
import { getProjects } from "./projects";
import type { Person } from "@/lib/types";
import { dateLocale, type Locale } from "@/lib/i18n";
import { buildGroups, type AllocationGroup, type BlockRow } from "@/lib/allocationGroups";

/** Antal veckor som visas, med början denna vecka. */
export const ALLOCATION_WEEKS = 8;
/** Planerade sprintar saknar säkert datum – vi antar två veckor. */
const SPRINT_DAYS = 14;

export type AllocationWeek = { start: string; number: number; label: string; current: boolean };

/** Planerat för en person, ett projekt och en vecka. */
export type AllocationBlock = { id: string; hours: number; note: string | null; taskId?: string | null; groupId?: string };

export type AllocationItem = {
  projectId: string;
  /** Sprinttid: ärenden i aktiva/planerade sprintar delat lika på sprintens veckor – eller det personen dragit den till */
  sprint: number;
  /** Automatiskt beräknad sprinttid (utan justering) */
  sprintAuto: number;
  /** Personen har ändrat sprinttiden för den här veckan */
  sprintAdjusted: boolean;
  /** Summa blockad tid */
  block: number;
  /** De enskilda blockaderna (tabellen allocations) */
  blocks: AllocationBlock[];
};

export type AllocationPerson = Person & { capacity: number };

export type AllocationView = {
  weeks: AllocationWeek[];
  people: AllocationPerson[];
  projects: { id: string; name: string; code: string | null }[];
  /** Öppna ärenden per projekt, för att koppla blockerad tid till ett ärende (valfritt) */
  tasks: { id: string; projectId: string; label: string }[];
  /** cells[personId][veckans måndag] = planerat per projekt */
  cells: Record<string, Record<string, AllocationItem[]>>;
  /** Allokeringsblock per person, som staplar över veckorna */
  groups: Record<string, AllocationGroup[]>;
};

export type SprintRow = { id: string; project_id: string; status: "planned" | "active"; starts_on: string | null; ends_on: string | null };

export const parse = (iso: string) => new Date(`${iso}T12:00`);

/** Vardagar (mån–fre) från och med `from` till och med `to`, grupperade per veckans måndag. */
export function weekdaysPerWeek(from: Date, to: Date) {
  const result = new Map<string, number>();
  for (let d = new Date(from); d <= to; d = addDays(d, 1)) {
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const key = toISODate(startOfWeek(d));
    result.set(key, (result.get(key) ?? 0) + 1);
  }
  return result;
}

/** Start/slut för varje sprint. Planerade börjar dagen efter projektets aktiva sprint (annars nästa måndag). */
export function sprintRanges(sprints: SprintRow[], today: Date) {
  const nextMonday = addDays(startOfWeek(today), 7);
  const activeEnd = new Map<string, Date>();
  const ranges = new Map<string, { from: Date; to: Date }>();
  for (const s of sprints.filter((s) => s.status === "active")) {
    const from = s.starts_on ? parse(s.starts_on) : startOfWeek(today);
    const to = s.ends_on ? parse(s.ends_on) : addDays(from, SPRINT_DAYS - 1);
    activeEnd.set(s.project_id, to);
    ranges.set(s.id, { from, to });
  }
  const thisMonday = startOfWeek(today);
  for (const s of sprints.filter((s) => s.status === "planned")) {
    const end = activeEnd.get(s.project_id);
    // En aktiv sprint som redan borde ha tagit slut pågår ändå – nästa sprint börjar tidigast nästa måndag
    const from = end && addDays(end, 1) >= thisMonday ? addDays(end, 1) : nextMonday;
    ranges.set(s.id, { from, to: addDays(from, SPRINT_DAYS - 1) });
  }
  return ranges;
}

function itemFor(cells: AllocationView["cells"], personId: string, week: string, projectId: string) {
  const list = ((cells[personId] ??= {})[week] ??= []);
  let item = list.find((i) => i.projectId === projectId);
  if (!item) list.push((item = { projectId, sprint: 0, sprintAuto: 0, sprintAdjusted: false, block: 0, blocks: [] }));
  return item;
}

function addSprint(cells: AllocationView["cells"], personId: string, week: string, projectId: string, hours: number) {
  const item = itemFor(cells, personId, week, projectId);
  item.sprint += hours;
  item.sprintAuto += hours;
}

function addBlock(cells: AllocationView["cells"], personId: string, week: string, projectId: string, block: AllocationBlock) {
  const item = itemFor(cells, personId, week, projectId);
  item.block += block.hours;
  item.blocks.push(block);
}

/**
 * Vad som är planerat per person och vecka, de kommande veckorna.
 * Admin ser alla; andra ser bara sin egen rad (`onlyUserId`).
 */
export async function getAllocationView(today: Date, onlyUserId: string | null = null, locale: Locale = "sv"): Promise<AllocationView> {
  const first = startOfWeek(today);
  const weeks: AllocationWeek[] = Array.from({ length: ALLOCATION_WEEKS }, (_, i) => {
    const d = addDays(first, i * 7);
    return {
      start: toISODate(d),
      number: isoWeekNumber(d),
      label: d.toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" }),
      current: i === 0,
    };
  });
  const weekSet = new Set(weeks.map((w) => w.start));

  const [projectList, dailyHours] = await Promise.all([getProjects(), getDailyHours()]);
  const projects = projectList
    .filter((p) => p.status !== "avslutat")
    .map((p) => ({ id: p.id, name: p.name, code: p.code }));
  const defaultCapacity = dailyHours * 5;

  if (!isSupabaseConfigured) return demoView(weeks, projects, defaultCapacity);

  const supabase = await createClient();
  let peopleQuery = supabase.from("profiles").select("id, full_name, email, avatar_url").eq("active", true).order("full_name");
  let blockQuery = supabase
    .from("allocations")
    .select("id, user_id, project_id, week_start, hours, note, kind, task_id, group_id")
    .gte("week_start", weeks[0].start)
    .lte("week_start", weeks[weeks.length - 1].start);
  if (onlyUserId) {
    peopleQuery = peopleQuery.eq("id", onlyUserId);
    blockQuery = blockQuery.eq("user_id", onlyUserId);
  }
  const [{ data: peopleRows, error: peopleError }, { data: sprintRows }, { data: blockRows, error: blockError }, { data: settingRows }, { data: taskRows }] =
    await Promise.all([
      peopleQuery,
      supabase.from("sprints").select("id, project_id, status, starts_on, ends_on").in("status", ["active", "planned"]),
      blockQuery,
      // Egen kapacitet om personen satt den (kolumnen finns kanske inte – då används standard)
      supabase.from("user_settings").select("user_id, daily_hours"),
      supabase.from("tasks").select("id, project_id, title, number, projects(code)").neq("status", "done").order("number", { ascending: false }).limit(1000),
    ]);
  if (peopleError) console.error("getAllocationView profiles:", peopleError.message);
  if (blockError) console.error("getAllocationView allocations:", blockError.message);

  const ownHours = new Map<string, number>();
  for (const row of (settingRows ?? []) as { user_id: string; daily_hours: number | string | null }[]) {
    const h = Number(row.daily_hours);
    if (row.daily_hours != null && h > 0) ownHours.set(row.user_id, h * 5);
  }
  const people: AllocationPerson[] = ((peopleRows ?? []) as Person[]).map((p) => ({ ...p, capacity: ownHours.get(p.id) ?? defaultCapacity }));

  const cells: AllocationView["cells"] = {};

  // 1) Ärenden i aktiva och planerade sprintar
  const sprints = (sprintRows ?? []) as SprintRow[];
  const ranges = sprintRanges(sprints, today);
  if (sprints.length) {
    let taskQuery = supabase
      .from("tasks")
      .select("assignee_id, project_id, sprint_id, estimate_hours")
      .in(
        "sprint_id",
        sprints.map((s) => s.id),
      )
      .neq("status", "done")
      .not("assignee_id", "is", null)
      .not("estimate_hours", "is", null);
    if (onlyUserId) taskQuery = taskQuery.eq("assignee_id", onlyUserId);
    const { data: tasks, error } = await taskQuery;
    if (error) console.error("getAllocationView tasks:", error.message);

    for (const t of (tasks ?? []) as { assignee_id: string; project_id: string; sprint_id: string; estimate_hours: number | string }[]) {
      const range = ranges.get(t.sprint_id);
      const hours = Number(t.estimate_hours);
      if (!range || !(hours > 0)) continue;
      // Det som är kvar att göra kan bara göras från och med den här veckan: veckor som redan passerat räknas bort,
      // och en sprint som borde ha tagit slut lägger allt på den här veckan
      const thisMonday = startOfWeek(today);
      if (range.to < thisMonday) {
        const wk = toISODate(thisMonday);
        if (weekSet.has(wk)) addSprint(cells, t.assignee_id, wk, t.project_id, hours);
        continue;
      }
      const from = range.from < thisMonday ? thisMonday : range.from;
      // Ärendets tid delas lika på sprintens återstående veckor (2 veckor = 50/50)
      const days = weekdaysPerWeek(from, range.to);
      const weeksInSprint = [...days.keys()];
      if (weeksInSprint.length === 0) {
        // Sprinten tar slut en helg – lägg allt i den veckan
        const wk = toISODate(startOfWeek(from));
        if (weekSet.has(wk)) addSprint(cells, t.assignee_id, wk, t.project_id, hours);
        continue;
      }
      for (const week of weeksInSprint) {
        if (weekSet.has(week)) addSprint(cells, t.assignee_id, week, t.project_id, hours / weeksInSprint.length);
      }
    }
  }

  // 2) Blockad tid och justerad sprinttid
  type Row = { id: string; user_id: string; project_id: string; week_start: string; hours: number | string; note: string | null; kind: string | null; task_id: string | null; group_id: string | null };
  const blockList: (BlockRow & { userId: string })[] = [];
  for (const b of (blockRows ?? []) as Row[]) {
    const hours = Number(b.hours);
    if (!weekSet.has(b.week_start)) continue;
    if (b.kind === "sprint") {
      const item = itemFor(cells, b.user_id, b.week_start, b.project_id);
      item.sprint = hours;
      item.sprintAdjusted = true;
    } else if (hours > 0) {
      const groupId = b.group_id ?? b.id;
      addBlock(cells, b.user_id, b.week_start, b.project_id, { id: b.id, hours, note: b.note, taskId: b.task_id, groupId });
      blockList.push({ id: b.id, week: b.week_start, hours, groupId, projectId: b.project_id, note: b.note, taskId: b.task_id, userId: b.user_id });
    }
  }

  // Block som började före (eller fortsätter efter) de visade veckorna
  const groupIds = [...new Set(blockList.filter((b) => b.groupId !== b.id).map((b) => b.groupId))];
  const outside = { before: new Set<string>(), after: new Set<string>() };
  if (groupIds.length) {
    const { data: outsideRows, error } = await supabase
      .from("allocations")
      .select("group_id, week_start")
      .in("group_id", groupIds)
      .or(`week_start.lt.${weeks[0].start},week_start.gt.${weeks[weeks.length - 1].start}`);
    if (error) console.error("getAllocationView outside:", error.message);
    for (const r of (outsideRows ?? []) as { group_id: string; week_start: string }[]) {
      (r.week_start < weeks[0].start ? outside.before : outside.after).add(r.group_id);
    }
  }
  const groups = groupsPerPerson(weeks, blockList, outside);

  const tasks = ((taskRows ?? []) as unknown as { id: string; project_id: string; title: string; number: number | null; projects: { code: string | null } | { code: string | null }[] | null }[]).map((t) => {
    const code = (Array.isArray(t.projects) ? t.projects[0]?.code : t.projects?.code) ?? null;
    return { id: t.id, projectId: t.project_id, label: `${code && t.number ? `${code}-${t.number} ` : ""}${t.title}` };
  });

  return { weeks, people, projects, tasks, cells, groups };
}

function groupsPerPerson(weeks: AllocationWeek[], rows: (BlockRow & { userId: string })[], outside?: { before: Set<string>; after: Set<string> }) {
  const byPerson = new Map<string, BlockRow[]>();
  for (const r of rows) byPerson.set(r.userId, [...(byPerson.get(r.userId) ?? []), r]);
  const starts = weeks.map((w) => w.start);
  return Object.fromEntries([...byPerson].map(([id, list]) => [id, buildGroups(starts, list, outside)]));
}

// ---------------------------------------------------------------------
// Exempeldata (demoläge)
// ---------------------------------------------------------------------
function demoView(weeks: AllocationWeek[], projects: AllocationView["projects"], capacity: number): AllocationView {
  const [anna, erik, sara, omar, maja] = DEMO_PEOPLE.map((p) => p.id);
  const w = weeks.map((x) => x.start);
  const cells: AllocationView["cells"] = {};
  let n = 0;
  const blocks: (BlockRow & { userId: string })[] = [];
  const put = (person: string, week: number, projectId: string, sprint: number, block: number, group?: string) => {
    if (!w[week]) return;
    if (sprint > 0) addSprint(cells, person, w[week], projectId, sprint);
    if (block > 0) {
      const id = `demo-${n++}`;
      const groupId = group ?? id;
      addBlock(cells, person, w[week], projectId, { id, hours: block, note: null, groupId });
      blocks.push({ id, week: w[week], hours: block, groupId, projectId, note: null, taskId: null, userId: person });
    }
  };
  put(anna, 0, "webb", 24, 8);
  put(anna, 0, "internt", 3, 6);
  put(anna, 1, "webb", 24, 0);
  put(anna, 2, "webb", 12, 16);
  put(erik, 0, "webb", 18, 0);
  put(erik, 1, "webb", 18, 0);
  put(erik, 1, "internt", 0, 8);
  put(erik, 3, "internt", 0, 20);
  put(sara, 0, "internt", 6, 30, "demo-sara-internt");
  put(sara, 1, "internt", 0, 30, "demo-sara-internt");
  put(sara, 2, "webb", 0, 12);
  put(anna, 1, "brand", 12, 0);
  put(anna, 2, "brand", 0, 8);
  put(erik, 0, "app", 14, 0);
  put(erik, 2, "app", 20, 0);
  put(erik, 3, "bank", 0, 10);
  put(sara, 0, "bank", 0, 6);
  put(sara, 3, "bank", 16, 24);
  put(omar, 0, "app", 10, 0);
  put(omar, 0, "bank", 8, 10);
  put(omar, 1, "bank", 8, 20);
  put(omar, 2, "webb", 0, 16);
  put(maja, 0, "bank", 0, 20);
  put(maja, 1, "brand", 0, 12);
  put(maja, 1, "app", 0, 6);
  put(maja, 3, "app", 0, 24);
  return { weeks, people: DEMO_PEOPLE.map((p) => ({ ...p, capacity })), projects, tasks: [], cells, groups: groupsPerPerson(weeks, blocks) };
}
