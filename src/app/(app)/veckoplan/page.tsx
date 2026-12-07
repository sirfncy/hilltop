import { Suspense } from "react";
import { GridSkeleton } from "@/components/Skeletons";
import { connection } from "next/server";
import { getProjects } from "@/lib/data/projects";
import { getPeople } from "@/lib/data/people";
import { getWeekTasks } from "@/lib/data/tasks";
import { getCalendarEvents } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { getMyAbsence } from "@/lib/data/absence";
import { getTodos } from "@/lib/data/inbox";
import { WeekView } from "./WeekView";
import { getTimeZone } from "@/lib/timezone-server";
import { dayRangeUtc, todayDateInTz } from "@/lib/timezone";

export const metadata = { title: "Veckoplan · Hilltop" };

const DAY_NAMES = ["Mån", "Tis", "Ons", "Tor", "Fre"];

export default function VeckoplanPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  return (
    <Suspense fallback={<div className="page"><GridSkeleton /></div>}>
      <Week searchParams={searchParams} />
    </Suspense>
  );
}

async function Week({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  await connection(); // rendera vid varje besök, så "idag" alltid stämmer
  const tz = await getTimeZone();
  const today = todayDateInTz(tz); // användarens lokala datum
  const v = (await searchParams).v;
  const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const weekStart = startOfWeek(m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : today);
  const [ownTasks, events, projects, people, absence, todos] = await Promise.all([
    getWeekTasks(weekStart),
    getCalendarEvents(new Date(dayRangeUtc(toISODate(weekStart), tz).from), new Date(dayRangeUtc(toISODate(addDays(weekStart, 4)), tz).to)),
    getProjects(),
    getPeople(),
    getMyAbsence(weekStart),
    getTodos().catch(() => []),
  ]);

  return (
    <WeekView
      eyebrow={weekStart.toLocaleDateString("sv-SE", { month: "long", year: "numeric" })}
      prevWeek={toISODate(addDays(weekStart, -7))}
      nextWeek={toISODate(addDays(weekStart, 7))}
      isCurrentWeek={toISODate(weekStart) === toISODate(startOfWeek(today))}
      absences={absence.week}
      title={`Vecka ${isoWeekNumber(weekStart)}`}
      days={DAY_NAMES.map((name, i) => {
        const date = addDays(weekStart, i);
        return { name, iso: toISODate(date), dayOfMonth: date.getDate() };
      })}
      todayISO={toISODate(today)}
      tasks={[...ownTasks, ...events]}
      projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))}
      demo={!isSupabaseConfigured}
      people={people}
      todos={todos.filter((x) => !x.done)}
    />
  );
}
