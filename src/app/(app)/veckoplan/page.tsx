import { Suspense } from "react";
import { GridSkeleton } from "@/components/Skeletons";
import { connection } from "next/server";
import { getProjects } from "@/lib/data/projects";
import { getPeople } from "@/lib/data/people";
import { getWeekTasks } from "@/lib/data/tasks";
import { getCalendarEvents } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { WeekView } from "./WeekView";
import { getTimeZone } from "@/lib/timezone-server";
import { dayRangeUtc, todayDateInTz } from "@/lib/timezone";

export const metadata = { title: "Veckoplan · Hilltop" };

const DAY_NAMES = ["Mån", "Tis", "Ons", "Tor", "Fre"];

export default function VeckoplanPage() {
  return (
    <Suspense fallback={<div className="page"><GridSkeleton /></div>}>
      <Week />
    </Suspense>
  );
}

async function Week() {
  await connection(); // rendera vid varje besök, så "idag" alltid stämmer
  const tz = await getTimeZone();
  const today = todayDateInTz(tz); // användarens lokala datum
  const weekStart = startOfWeek(today);
  const [ownTasks, events, projects, people] = await Promise.all([
    getWeekTasks(weekStart),
    getCalendarEvents(new Date(dayRangeUtc(toISODate(weekStart), tz).from), new Date(dayRangeUtc(toISODate(addDays(weekStart, 4)), tz).to)),
    getProjects(),
    getPeople(),
  ]);

  return (
    <WeekView
      eyebrow={today.toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" })}
      title={`Vecka ${isoWeekNumber(today)}`}
      days={DAY_NAMES.map((name, i) => {
        const date = addDays(weekStart, i);
        return { name, iso: toISODate(date), dayOfMonth: date.getDate() };
      })}
      todayISO={toISODate(today)}
      tasks={[...ownTasks, ...events]}
      projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))}
      demo={!isSupabaseConfigured}
      people={people}
    />
  );
}
