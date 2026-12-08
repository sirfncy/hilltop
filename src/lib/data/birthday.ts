import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { AbsenceKind } from "@/lib/absence";

/** Din egen födelsedag som { month, day }. null om den inte är satt (eller om migrationen inte är körd än). */
export async function getMyBirthday(): Promise<{ month: number; day: number } | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data, error } = await supabase.from("profiles").select("birthday").eq("id", auth.user.id).maybeSingle();
  if (error || !data?.birthday) return null;
  const [, m, d] = String(data.birthday).split("-").map(Number);
  return { month: m, day: d };
}

export type Birthday = { id: string; name: string; avatar: string | null };

/** Kollegor som fyller år på det givna datumet (YYYY-MM-DD, i din tidszon). Du själv räknas inte. */
export async function getBirthdaysOn(todayISO: string): Promise<Birthday[]> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const md = todayISO.slice(5);
  const year = Number(todayISO.slice(0, 4));
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const { data, error } = await supabase.from("profiles").select("id, full_name, email, avatar_url, birthday").eq("active", true).not("birthday", "is", null);
  if (error || !data) return [];
  return data
    .filter((p) => {
      if (p.id === auth.user?.id) return false;
      const b = String(p.birthday).slice(5);
      // 29 februari firas 28 februari under år utan skottdag
      return b === md || (b === "02-29" && !leap && md === "02-28");
    })
    .map((p) => ({ id: p.id as string, name: (p.full_name ?? p.email ?? "?") as string, avatar: (p.avatar_url as string | null) ?? null }));
}

export type AwayPerson = { id: string; name: string; avatar: string | null; start: string; end: string };
export type AwayCluster = { kind: AbsenceKind; start: string; end: string; people: AwayPerson[] };

/**
 * Vilka kollegor som är lediga (godkänd semester, ledighet och föräldraledighet) mellan två datum.
 * Samma sort av ledighet som överlappar i tid slås ihop till ett kluster.
 */
export async function getTeamAway(fromISO: string, toISO: string): Promise<AwayCluster[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("team_away", { p_from: fromISO, p_to: toISO });
  if (error || !Array.isArray(data)) return [];
  const rows = (data as { user_id: string; full_name: string | null; avatar_url: string | null; kind: AbsenceKind; start_date: string; end_date: string }[]).map((r) => ({
    kind: r.kind,
    person: { id: r.user_id, name: r.full_name ?? "?", avatar: r.avatar_url, start: r.start_date, end: r.end_date } satisfies AwayPerson,
  }));
  const clusters: AwayCluster[] = [];
  for (const kind of ["semester", "ledighet", "foraldraledighet"] as const) {
    const mine = rows.filter((r) => r.kind === kind).sort((a, b) => a.person.start.localeCompare(b.person.start));
    let cur: AwayCluster | null = null;
    for (const { person } of mine) {
      if (cur && person.start <= cur.end) {
        cur.people.push(person);
        if (person.end > cur.end) cur.end = person.end;
      } else {
        cur = { kind, start: person.start, end: person.end, people: [person] };
        clusters.push(cur);
      }
    }
  }
  return clusters;
}

/** Kollegor som är lediga under en vecka – en rad per person, till veckoplanen. */
export async function getAwayPeople(fromISO: string, toISO: string): Promise<{ id: string; name: string; start: string; end: string }[]> {
  const clusters = await getTeamAway(fromISO, toISO);
  const seen = new Set<string>();
  return clusters
    .flatMap((c) => c.people)
    .filter((p) => (seen.has(`${p.id}-${p.start}`) ? false : (seen.add(`${p.id}-${p.start}`), true)))
    .map((p) => ({ id: p.id, name: p.name, start: p.start, end: p.end }));
}
