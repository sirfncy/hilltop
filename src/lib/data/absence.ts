import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { addDays, toISODate } from "@/lib/week";

import { vacationPeriod, DEFAULT_VACATION_MONTH, type Absence, type AbsenceKind, type AbsenceStatus, type VacationBalance } from "@/lib/absence";
import { getVacationMonth } from "@/lib/settings";
import { todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";

export * from "@/lib/absence";

type Row = {
  id: string;
  kind: AbsenceKind;
  start_date: string;
  end_date: string;
  hours_per_day: number | string | null;
  note: string | null;
  status: AbsenceStatus;
  profiles?: unknown;
};

const map = (r: Row): Absence => ({
  id: r.id,
  kind: r.kind,
  start_date: r.start_date,
  end_date: r.end_date,
  hours_per_day: r.hours_per_day == null ? null : Number(r.hours_per_day),
  note: r.note,
  status: r.status,
  person: (r.profiles as { full_name: string | null; email: string | null } | null)?.full_name ?? (r.profiles as { email: string | null } | null)?.email ?? null,
});

/**
 * Min frånvaro: det som berör veckan (ej nekat), semester i nuvarande semesterperiod,
 * och övrig frånvaro (sjuk, VAB, föräldraledighet, ledighet) i ett valt kalenderår.
 */
export async function getMyAbsence(weekStart: Date, calendarYear: number): Promise<{ week: Absence[]; vacation: Absence[]; year: Absence[] }> {
  if (!isSupabaseConfigured) return demo(weekStart, calendarYear);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { week: [], vacation: [], year: [] };
  const weekEnd = toISODate(addDays(weekStart, 6));
  const period = vacationPeriod(todayInTz(await getTimeZone()), await getVacationMonth()); // nuvarande semesterperiod, i din tidszon
  const calStart = `${calendarYear}-01-01`;
  const calEnd = `${calendarYear}-12-31`;
  const lowerBound = [period.start, calStart, toISODate(weekStart)].sort()[0];
  const { data, error } = await supabase
    .from("absence_requests")
    .select("id, kind, start_date, end_date, hours_per_day, note, status")
    .eq("user_id", auth.user.id)
    .gte("end_date", lowerBound)
    .lte("start_date", [period.end, calEnd, weekEnd].sort().reverse()[0])
    .order("start_date", { ascending: false })
    .limit(200);
  if (error) {
    console.error("getMyAbsence:", error.message);
    return { week: [], vacation: [], year: [] };
  }
  const all = (data as Row[]).map(map);
  return {
    week: all.filter((a) => a.status !== "rejected" && a.start_date <= weekEnd && a.end_date >= toISODate(weekStart)),
    vacation: all.filter((a) => a.kind === "semester" && a.end_date >= period.start && a.start_date <= period.end),
    year: all.filter((a) => a.kind !== "semester" && a.end_date >= calStart && a.start_date <= calEnd),
  };
}

/** Dina semesterdagar i nuvarande period. null om det inte går att räkna (t.ex. innan migrationen är körd). */
export async function getMyVacation(): Promise<VacationBalance | null> {
  if (!isSupabaseConfigured) {
    const per = vacationPeriod(todayInTz(await getTimeZone()), DEFAULT_VACATION_MONTH);
    return { total: 25, used: 5, remaining: 20, periodStart: per.start, periodEnd: per.end };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_vacation");
  if (error) {
    console.error("getMyVacation:", error.message);
    return null;
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    | { total: number | string; used: number | string; remaining: number | string; period_start: string; period_end: string }
    | undefined;
  return row ? { total: Number(row.total), used: Number(row.used), remaining: Number(row.remaining), periodStart: row.period_start, periodEnd: row.period_end } : null;
}

/** Admin/ekonomi: andras ansökningar som väntar på beslut. */
export async function getAbsenceToDecide(): Promise<Absence[] | null> {
  const me = await getCurrentProfile();
  if (!me || (me.role !== "admin" && me.role !== "ekonomi")) return null;
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("absence_requests")
    .select("id, kind, start_date, end_date, hours_per_day, note, status, profiles!absence_requests_user_id_fkey(full_name, email)")
    .eq("status", "pending")
    .neq("user_id", me.id)
    .order("start_date")
    .limit(50);
  if (error) {
    console.error("getAbsenceToDecide:", error.message);
    return [];
  }
  return (data as Row[]).map(map);
}

function demo(weekStart: Date, calendarYear: number) {
  const vab: Absence = {
    id: "demo-vab",
    kind: "vab",
    start_date: toISODate(addDays(weekStart, 3)),
    end_date: toISODate(addDays(weekStart, 3)),
    hours_per_day: 4,
    note: null,
    status: "pending",
  };
  const semester: Absence = {
    id: "demo-sem",
    kind: "semester",
    start_date: toISODate(addDays(weekStart, 21)),
    end_date: toISODate(addDays(weekStart, 25)),
    hours_per_day: null,
    note: "Jul",
    status: "approved",
  };
  const sjuk: Absence = {
    id: "demo-sjuk",
    kind: "sjuk",
    start_date: toISODate(addDays(weekStart, -10)),
    end_date: toISODate(addDays(weekStart, -9)),
    hours_per_day: null,
    note: null,
    status: "approved",
  };
  const thisYear = Number(toISODate(weekStart).slice(0, 4)) === calendarYear;
  return { week: [vab], vacation: [semester], year: thisYear ? [vab, sjuk] : [] };
}
