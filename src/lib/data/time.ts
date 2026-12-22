import { createClient, getAuth } from "@/lib/supabase/server";
import { projectMoney, subprojectMoney } from "@/lib/data/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, toISODate } from "@/lib/week";
import { getRecentMeetings } from "@/lib/google";
import { getHalfDayBeforeHoliday } from "@/lib/settings";
import { isHolidayEve, isWorkday } from "@/lib/holidays";
import { clockInTz, dateInTz, dayRangeUtc, todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import type { WorkType } from "@/lib/types";

export type TimeEntry = {
  id: string;
  date: string; // YYYY-MM-DD
  hours: number;
  description: string | null;
  project_id: string | null;
  task_id: string | null;
  subproject_id: string | null;
  billable: boolean;
  project_name: string | null;
  project_code: string | null;
  task_key: string | null;
  task_title: string | null;
  work_type_id: string | null;
  work_type_name: string | null;
  auto: boolean; // skapad från Veckoplan
  locked: boolean;
};

const DEMO_WORK_TYPES: WorkType[] = [
  { id: "wt-projektledning", key: "projektledning", name: "Projektledning" },
  { id: "wt-backend", key: "backend", name: "Backend" },
  { id: "wt-frontend", key: "frontend", name: "Frontend" },
  { id: "wt-design", key: "design", name: "Design" },
  { id: "wt-internmote", key: "internmote", name: "Internmöte" },
  { id: "wt-kundmote", key: "kundmote", name: "Kundmöte" },
  { id: "wt-mentorskap", key: "mentorskap", name: "Mentorskap" },
];

/** Arbetstyperna att välja mellan när man registrerar tid. */
export async function getWorkTypes(): Promise<WorkType[]> {
  if (!isSupabaseConfigured) return DEMO_WORK_TYPES;
  const supabase = await createClient();
  const { data, error } = await supabase.from("work_types").select("id, key, name").order("position");
  if (error) {
    console.error("getWorkTypes:", error.message);
    return [];
  }
  return data;
}

/** Den inloggades tidrapporter för en vecka (mån–sön). */
export async function getWeekTime(weekStart: Date): Promise<TimeEntry[]> {
  if (!isSupabaseConfigured) return demo(weekStart);
  const supabase = await createClient();
  const auth = await getAuth();
  const { data, error } = await supabase
    .from("time_entries")
    // "*" så att sidan fungerar även innan subproject_id/work_type_id finns
    .select("*, projects(name, code), tasks(number, title), work_types(name)")
    .eq("user_id", auth.user?.id ?? "")
    .eq("status", "approved")
    .gte("date", toISODate(weekStart))
    .lte("date", toISODate(addDays(weekStart, 6)))
    .order("date")
    .order("created_at");
  if (error) {
    // Kasta i stället för att visa en tom vecka – annars ser ett avbrott ut som "ingen tid rapporterad"
    console.error("getWeekTime:", error.message);
    throw new Error("Tiden kunde inte hämtas.");
  }
  return data.map((e) => {
    const p = e.projects as unknown as { name: string; code: string | null } | null;
    const t = e.tasks as unknown as { number: number | null; title: string } | null;
    const wt = e.work_types as unknown as { name: string } | null;
    return {
      id: e.id,
      date: e.date,
      hours: Number(e.hours),
      description: e.description,
      project_id: e.project_id,
      task_id: e.task_id,
      subproject_id: (e as { subproject_id?: string | null }).subproject_id ?? null,
      billable: e.billable,
      project_name: p?.name ?? null,
      project_code: p?.code ?? null,
      task_key: t && p?.code && t.number ? `${p.code}-${t.number}` : null,
      task_title: t?.title ?? null,
      work_type_id: (e as { work_type_id?: string | null }).work_type_id ?? null,
      work_type_name: wt?.name ?? null,
      auto: Boolean(e.source_key) && !e.source_key?.startsWith("done:"), // "done:" = från ett klart ärende, visas som vanlig tid
      locked: e.locked,
    };
  });
}

function demo(weekStart: Date): TimeEntry[] {
  const e = (i: number, day: number, hours: number, description: string, web = false, app = false, retainer = false): TimeEntry => ({
    id: String(i),
    date: toISODate(addDays(weekStart, day)),
    hours,
    description: app ? description : web ? "Startsidans bildformat" : description,
    project_id: app ? "demo-app" : web ? "demo-web" : "demo-int",
    task_id: app ? "demo-a2" : null,
    subproject_id: web ? (retainer ? "demo-sub-2" : "demo-sub-1") : null,
    billable: web || app,
    project_name: app ? "Fjällstugan" : web ? "Kund AB" : "Internt",
    project_code: app ? "APP" : web ? "WEB" : "INT",
    task_key: app ? "APP-2" : null,
    task_title: app ? "Bokningskalender" : null,
    work_type_id: app ? "wt-frontend" : web ? "wt-design" : "wt-internmote",
    work_type_name: app ? "Frontend" : web ? "Design" : "Internmöte",
    auto: !web && !app,
    locked: false,
  });
  return [
    e(1, 0, 1, "Måndagsmöte"),
    e(2, 0, 3, "Workshop: vision till strategi"),
    e(4, 0, 4.5, "", true),
    e(3, 1, 1, "Prepp fakturering"),
    e(5, 1, 6.5, "", true, false, true),
    e(6, 2, 4, "", true),
    e(7, 2, 4, "Kalendervy och dagsval", false, true),
    e(8, 3, 2, "Daily och planering"),
    e(9, 3, 6, "Månadsvy, felsökning av tidszoner", false, true),
  ];
}

export type ProjectWithTasks = {
  id: string;
  name: string;
  code: string | null;
  /** false = tid på projektet är aldrig debiterbar (då visas inte valet) */
  billable: boolean;
  /** Timpris i kr (null = inget satt) */
  hourly_rate: number | null;
  /** Finns subprojekt måste tiden läggas på ett av dem */
  subprojects: { id: string; name: string; hourly_rate: number | null; non_billable?: boolean | null }[];
  tasks: { id: string; key: string | null; title: string; done: boolean }[];
};

/** Hur länge ett klart ärende finns kvar att välja när man registrerar tid. */
const DONE_TASKS_DAYS = 60;

/** Projekt med sina ärenden – för att välja vad tiden gäller. */
export async function getProjectsWithTasks(): Promise<ProjectWithTasks[]> {
  if (!isSupabaseConfigured) {
    return [
      { id: "demo-int", name: "Internt", code: "INT", billable: false, hourly_rate: null, subprojects: [], tasks: [] },
      {
        id: "demo-app",
        name: "Fjällstugan",
        code: "APP",
        billable: true,
        hourly_rate: 1100,
        subprojects: [],
        tasks: [
          { id: "demo-a2", key: "APP-2", title: "Bokningskalender", done: false },
          { id: "demo-a4", key: "APP-4", title: "Betalning med Swish", done: false },
        ],
      },
      {
        id: "demo-web",
        name: "Kund AB",
        code: "WEB",
        billable: true,
        hourly_rate: 1100,
        subprojects: [
          { id: "demo-sub-1", name: "Ny webbplats", hourly_rate: null },
          { id: "demo-sub-2", name: "Retainer", hourly_rate: 0 },
        ],
        tasks: [
          { id: "demo-t12", key: "WEB-12", title: "Ny startsida", done: false },
          { id: "demo-t14", key: "WEB-14", title: "Bildformat i hero", done: false },
        ],
      },
    ];
  }
  const supabase = await createClient();
  // Öppna ärenden, och klara ärenden från de senaste 60 dagarna (tid läggs ibland i efterhand). Äldre klara
  // ärenden hämtas inte – listan skulle annars växa för varje vecka. Rör en sparad tidpost ett äldre ärende
  // visas det ändå i tidpanelen (posten har ärendets namn med sig).
  const since = new Date(Date.now() - DONE_TASKS_DAYS * 86_400_000).toISOString();
  // "*" så att sidan fungerar även innan kolumnen billable finns
  const [{ data, error }, { data: subRows }, projMoney, subMoney] = await Promise.all([
    // Pausade projekt går inte att registrera tid på
    supabase
      .from("projects")
      .select("id, name, code, billable, tasks(id, number, title, status)")
      .neq("status", "pausat")
      .or(`status.neq.done,completed_at.gte.${since},and(completed_at.is.null,updated_at.gte.${since})`, { referencedTable: "tasks" })
      .order("name"),
    supabase.from("subprojects").select("id, project_id, name").eq("active", true).order("name"),
    projectMoney(supabase),
    subprojectMoney(supabase),
  ]);
  if (error || !data) {
    console.error("getProjectsWithTasks:", error?.message);
    throw new Error("Kunderna kunde inte hämtas.");
  }
  return data.map((p) => ({
    id: p.id,
    name: p.name,
    code: p.code,
    billable: (p as { billable?: boolean }).billable !== false,
    hourly_rate: projMoney.get(p.id)?.hourly_rate ?? null,
    subprojects: (subRows ?? [])
      .filter((sp) => sp.project_id === p.id)
      .map((sp) => ({ id: sp.id, name: sp.name, hourly_rate: subMoney.get(sp.id)?.hourly_rate ?? null, non_billable: subMoney.get(sp.id)?.non_billable ?? null })),
    tasks: ((p.tasks ?? []) as { id: string; number: number | null; title: string; status: string }[])
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
      .map((t) => ({
        id: t.id,
        key: p.code && t.number ? `${p.code}-${t.number}` : null,
        title: t.title,
        done: t.status === "done",
      })),
  }));
}

export type PendingTime = {
  id: string;
  date: string;
  hours: number;
  description: string | null;
  /** Varifrån förslaget kom */
  origin: "done" | "meeting" | "other";
  project_id: string | null;
  task_id: string | null;
  task_key: string | null;
  task_title: string | null;
  /** Ärendets ursprungliga estimat i timmar (null = saknades) */
  estimate_hours: number | null;
  /** Inget estimat fanns – du behöver fylla i tiden */
  needs_hours: boolean;
};

/** Demoläge: två förslag att godkänna – ett klart ärende och ett möte. */
function demoPending(today: string): PendingTime[] {
  const base = { description: null, needs_hours: false };
  return [
    {
      ...base,
      id: "demo-pending-1",
      date: today,
      hours: 6,
      origin: "done",
      project_id: "demo-app",
      task_id: "demo-a2",
      task_key: "APP-2",
      task_title: "Bokningskalender",
      estimate_hours: 6,
    },
    {
      ...base,
      id: "demo-pending-2",
      date: today,
      hours: 1,
      description: "Avstämning med Kund AB",
      origin: "meeting",
      project_id: "demo-web",
      task_id: null,
      task_key: null,
      task_title: null,
      estimate_hours: null,
    },
  ];
}

/**
 * Tidsförslag som väntar på ditt godkännande.
 * Med `sync` hämtas först nya kalendermöten in (långsamt – ett anrop till Google, högst var femte minut); utan går det snabbt.
 */
export async function getPendingTime(sync = true): Promise<PendingTime[]> {
  if (!isSupabaseConfigured) return demoPending(todayInTz(await getTimeZone()));
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return [];
  // Google får högst drygt en sekund på sig; hinner det inte med kommer mötena med nästa gång sidan öppnas
  if (sync) {
    const imported = importMeetings(supabase, auth.user.id).catch((e) => console.error("importMeetings:", e instanceof Error ? e.message : e));
    await Promise.race([imported, new Promise((r) => setTimeout(r, 1200))]);
  }
  const { data, error } = await supabase
    .from("time_entries")
    .select("id, date, hours, description, source_key, project_id, task_id, projects(code), tasks(number, title, estimate_hours)")
    .eq("user_id", auth.user.id)
    .eq("status", "pending")
    .order("date", { ascending: false })
    .limit(50);
  if (error) {
    console.error("getPendingTime:", error.message);
    return [];
  }
  return data.map((e) => {
    const p = e.projects as unknown as { code: string | null } | null;
    const t = e.tasks as unknown as { number: number | null; title: string; estimate_hours: number | string | null } | null;
    return {
      id: e.id,
      date: e.date,
      hours: Number(e.hours),
      description: e.description,
      origin: e.source_key?.startsWith("done:") ? "done" : e.source_key?.startsWith("gcal:") ? "meeting" : "other",
      project_id: e.project_id,
      task_id: e.task_id,
      task_key: t && p?.code && t.number ? `${p.code}-${t.number}` : null,
      task_title: t?.title ?? null,
      estimate_hours: t?.estimate_hours == null ? null : Number(t.estimate_hours),
      needs_hours: Number(e.hours) === 0,
    };
  });
}

/** Kalendermöten (du + minst en till) de senaste 14 dagarna blir tidsförslag – en gång per möte. */
/** När kalendermötena senast hämtades in per användare (minne per serverinstans). */
const meetingsImportedAt = new Map<string, number>();
const MEETING_IMPORT_MS = 5 * 60_000;

/** Hämtar nya kalendermöten som tidsförslag – högst var femte minut per användare, eftersom Google är långsamt. */
async function importMeetings(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  if (Date.now() - (meetingsImportedAt.get(userId) ?? 0) < MEETING_IMPORT_MS) return;
  meetingsImportedAt.set(userId, Date.now());
  const now = new Date();
  const meetings = await getRecentMeetings(addDays(now, -14), now);
  if (!meetings.length) return;
  const { error } = await supabase.from("time_entries").upsert(
    meetings.map((m) => ({
      user_id: userId,
      date: m.date,
      hours: m.hours,
      description: m.title,
      status: "pending",
      source_key: `gcal:${m.id}`, // samma nyckel som när du bockar av mötet i veckoplanen
    })),
    { onConflict: "user_id,source_key", ignoreDuplicates: true },
  );
  if (error) console.error("importMeetings:", error.message);
}

/* ---------- Översikt: flex, allokering och förslag ---------- */

export type FlexBalance = { balance: number; since: string | null };

/** Arbetsdagen anses börja kl 08:00 (samma klockslag som morgonpåminnelsen i TimeReminder). */
const WORKDAY_START = "08:00";

/** Minuter mellan två "HH:MM"-klockslag (kan bli negativt om `now` är tidigare än `from`). */
function minutesSince(from: string, nowHHMM: string) {
  const [fh, fm] = from.split(":").map(Number);
  const [nh, nm] = nowHHMM.split(":").map(Number);
  return nh * 60 + nm - (fh * 60 + fm);
}

/**
 * Ditt flexsaldo (timmar tillgodo, negativt = minus) – i realtid.
 * Databasen räknar fram till och med igår. Dagens mål räknas proportionellt mot klockan
 * (arbetsdagen börjar kl 08:00): har du registrerat mindre än den tid som hunnit gå syns
 * minuset direkt, i stället för att vänta till dagen är slut.
 */
export async function getMyFlex(dailyHours: number): Promise<FlexBalance | null> {
  if (!isSupabaseConfigured) return { balance: 6.5, since: "2026-11-30" };
  const supabase = await createClient();
  const tz = await getTimeZone();
  const today = todayInTz(tz);
  const auth = await getAuth();
  const [{ data, error }, { data: todayRows }, { data: awayRows }] = await Promise.all([
    supabase.rpc("my_flex"),
    supabase.from("time_entries").select("hours").eq("user_id", auth.user?.id ?? "").eq("status", "approved").eq("date", today),
    supabase
      .from("absence_requests")
      .select("hours_per_day")
      .eq("user_id", auth.user?.id ?? "")
      .eq("status", "approved")
      .lte("start_date", today)
      .gte("end_date", today),
  ]);
  if (error) {
    console.error("getMyFlex:", error.message);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as { balance: number | string; since: string | null } | undefined;
  const logged = (todayRows ?? []).reduce((sum, e) => sum + Number(e.hours), 0);
  const halfEve = await getHalfDayBeforeHoliday();
  const dayTarget = !isWorkday(today) ? 0 : halfEve && isHolidayEve(today) ? dailyHours / 2 : dailyHours;
  const elapsedHours = Math.max(0, minutesSince(WORKDAY_START, clockInTz(new Date(), tz))) / 60;
  const required = Math.min(dayTarget, elapsedHours);
  const away = required ? Math.min(required, (awayRows ?? []).reduce((sum, a) => sum + (a.hours_per_day == null ? dayTarget : Number(a.hours_per_day)), 0)) : 0;
  const todayExtra = logged + away - required;
  const since = row?.since ?? (todayExtra !== 0 ? today : null);
  return { balance: Number(row?.balance ?? 0) + todayExtra, since };
}

export type AllocationRow = {
  project_id: string;
  name: string;
  code: string | null;
  allocated: number;
  logged: number;
};

/** Din allokering för veckan, per projekt, jämfört med vad du registrerat. */
export async function getMyWeekAllocation(weekStart: Date, entries: TimeEntry[]): Promise<AllocationRow[]> {
  const logged = new Map<string, number>();
  for (const e of entries) if (e.project_id) logged.set(e.project_id, (logged.get(e.project_id) ?? 0) + e.hours);

  if (!isSupabaseConfigured) {
    return [
      { project_id: "demo-web", name: "Kund AB", code: "WEB", allocated: 24, logged: logged.get("demo-web") ?? 0 },
      { project_id: "demo-app", name: "Fjällstugan", code: "APP", allocated: 10, logged: logged.get("demo-app") ?? 0 },
      { project_id: "demo-int", name: "Internt", code: "INT", allocated: 4, logged: logged.get("demo-int") ?? 0 },
    ];
  }
  const supabase = await createClient();
  const auth = await getAuth();
  const { data, error } = await supabase
    .from("allocations")
    .select("project_id, hours, projects(name, code)")
    .eq("user_id", auth.user?.id ?? "")
    .eq("week_start", toISODate(weekStart));
  if (error) {
    console.error("getMyWeekAllocation:", error.message);
    return [];
  }
  const rows: AllocationRow[] = data
    .filter((a) => Number(a.hours) > 0)
    .map((a) => {
      const p = a.projects as unknown as { name: string; code: string | null } | null;
      return { project_id: a.project_id, name: p?.name ?? "Projekt", code: p?.code ?? null, allocated: Number(a.hours), logged: logged.get(a.project_id) ?? 0 };
    });
  if (!rows.length) return [];
  // Tid på projekt du inte är allokerad på
  for (const e of entries) {
    if (!e.project_id || rows.some((r) => r.project_id === e.project_id)) continue;
    rows.push({ project_id: e.project_id, name: e.project_name ?? "Projekt", code: e.project_code, allocated: 0, logged: logged.get(e.project_id) ?? 0 });
  }
  return rows.sort((a, b) => b.allocated - a.allocated);
}

export type TimeSuggestion = {
  date: string;
  project_id: string;
  task_id: string;
  task_key: string | null;
  task_title: string;
  /** Hur många kommentarer du skrev på ärendet den dagen */
  comments: number;
};


/**
 * Ärenden du kommenterat under veckan – du har troligen jobbat med dem den dagen.
 * Ärenden som redan har tid samma dag föreslås inte.
 */
export async function getCommentSuggestions(weekStart: Date, entries: TimeEntry[]): Promise<TimeSuggestion[]> {
  const tz = await getTimeZone();
  if (!isSupabaseConfigured) {
    const today = todayInTz(tz);
    const inWeek = today >= toISODate(weekStart) && today <= toISODate(addDays(weekStart, 6));
    return inWeek ? [{ date: today, project_id: "demo-web", task_id: "demo-t12", task_key: "WEB-12", task_title: "Ny startsida", comments: 2 }] : [];
  }
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return [];
  // Veckan i användarens tidszon: måndag 00:00 till nästa måndag 00:00 lokal tid
  const from = dayRangeUtc(toISODate(weekStart), tz).from;
  const to = dayRangeUtc(toISODate(addDays(weekStart, 6)), tz).to;
  const { data, error } = await supabase
    .from("task_comments")
    .select("created_at, tasks(id, number, title, project_id, projects(code))")
    .eq("author_id", auth.user.id)
    .gte("created_at", from)
    .lt("created_at", to)
    .limit(200);
  if (error) {
    console.error("getCommentSuggestions:", error.message);
    return [];
  }
  const out = new Map<string, TimeSuggestion>();
  for (const c of data) {
    const t = c.tasks as unknown as { id: string; number: number | null; title: string; project_id: string | null; projects: { code: string | null } | null } | null;
    if (!t?.project_id) continue;
    const date = dateInTz(c.created_at, tz);
    if (entries.some((e) => e.date === date && e.task_id === t.id)) continue;
    const key = `${date}:${t.id}`;
    const prev = out.get(key);
    if (prev) prev.comments += 1;
    else
      out.set(key, {
        date,
        project_id: t.project_id,
        task_id: t.id,
        task_key: t.projects?.code && t.number ? `${t.projects.code}-${t.number}` : null,
        task_title: t.title,
        comments: 1,
      });
  }
  return [...out.values()];
}
