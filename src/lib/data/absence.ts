import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { addDays, toISODate } from "@/lib/week";

import type { Absence, AbsenceKind, AbsenceStatus } from "@/lib/absence";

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

/** Mina ansökningar (ej nekade) som berör veckan, plus kommande och väntande. */
export async function getMyAbsence(weekStart: Date): Promise<{ week: Absence[]; upcoming: Absence[] }> {
  if (!isSupabaseConfigured) return demo(weekStart);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { week: [], upcoming: [] };
  const weekEnd = toISODate(addDays(weekStart, 6));
  const today = toISODate(new Date());
  const { data, error } = await supabase
    .from("absence_requests")
    .select("id, kind, start_date, end_date, hours_per_day, note, status")
    .eq("user_id", auth.user.id)
    .gte("end_date", [today, toISODate(weekStart)].sort()[0])
    .order("start_date")
    .limit(50);
  if (error) {
    console.error("getMyAbsence:", error.message);
    return { week: [], upcoming: [] };
  }
  const all = (data as Row[]).map(map);
  return {
    week: all.filter((a) => a.status !== "rejected" && a.start_date <= weekEnd && a.end_date >= toISODate(weekStart)),
    upcoming: all.filter((a) => a.end_date >= today),
  };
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

function demo(weekStart: Date) {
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
  return { week: [vab], upcoming: [vab, semester] };
}
