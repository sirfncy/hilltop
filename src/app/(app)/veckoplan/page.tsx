import { Suspense } from "react";
import { WeekSkeleton } from "@/components/Skeletons";
import { connection } from "next/server";
import { getProjects } from "@/lib/data/projects";
import { getPeople } from "@/lib/data/people";
import { getWeekTasks } from "@/lib/data/tasks";
import { getCalendarEvents } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { getMyAbsence } from "@/lib/data/absence";
import { getAwayPeople } from "@/lib/data/birthday";
import { WeekView } from "./WeekView";
import { getTimeZone } from "@/lib/timezone-server";
import { getLocale } from "@/lib/locale";
import { dayRangeUtc, todayDateInTz } from "@/lib/timezone";
import { dateLocale, t } from "@/lib/i18n";

export const metadata = { title: "Veckoplan · Hilltop" };

const DAY_NAMES = ["Mån", "Tis", "Ons", "Tor", "Fre"];

export default function VeckoplanPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  return (
    <Suspense fallback={<div className="page h-full"><WeekSkeleton /></div>}>
      <Week searchParams={searchParams} />
    </Suspense>
  );
}

async function Week({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  await connection(); // rendera vid varje besök, så "idag" alltid stämmer
  const [tz, locale] = await Promise.all([getTimeZone(), getLocale()]);
  const today = todayDateInTz(tz); // användarens lokala datum
  const v = (await searchParams).v;
  const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const weekStart = startOfWeek(m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : today);
  // Google Kalender väntas inte in – händelserna fylls på i veckan när de kommer
  const events = getCalendarEvents(new Date(dayRangeUtc(toISODate(weekStart), tz).from), new Date(dayRangeUtc(toISODate(addDays(weekStart, 4)), tz).to)).catch(() => []);
  const [ownTasks, projects, people, absence, away] = await Promise.all([
    getWeekTasks(weekStart),
    getProjects(),
    getPeople(),
    getMyAbsence(weekStart, Number(toISODate(today).slice(0, 4))),
    isSupabaseConfigured ? getAwayPeople(toISODate(weekStart), toISODate(addDays(weekStart, 4))) : Promise.resolve([{ id: "d1", name: "Sara Lind", start: toISODate(addDays(weekStart, 1)), end: toISODate(addDays(weekStart, 2)) }, { id: "d2", name: "Omar Khan", start: toISODate(addDays(weekStart, 2)), end: toISODate(addDays(weekStart, 2)) }]),
  ]);

  return (
    <WeekView
      eyebrow={weekStart.toLocaleDateString(dateLocale(locale), { month: "long", year: "numeric" })}
      prevWeek={toISODate(addDays(weekStart, -7))}
      nextWeek={toISODate(addDays(weekStart, 7))}
      isCurrentWeek={toISODate(weekStart) === toISODate(startOfWeek(today))}
      absences={absence.week}
      away={away}
      title={t(locale, "Vecka {n}", { n: isoWeekNumber(weekStart) })}
      days={DAY_NAMES.map((name, i) => {
        const date = addDays(weekStart, i);
        return { name: t(locale, name), iso: toISODate(date), dayOfMonth: date.getDate() };
      })}
      todayISO={toISODate(today)}
      tasks={ownTasks}
      events={events}
      projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))}
      demo={!isSupabaseConfigured}
      people={people}
      locale={locale}
    />
  );
}
