import { Suspense } from "react";
import { WeekSkeleton } from "@/components/Skeletons";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { getProjects } from "@/lib/data/projects";
import { getPeople } from "@/lib/data/people";
import { getWeekTasks } from "@/lib/data/tasks";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { getMyAbsence } from "@/lib/data/absence";
import { getAwayPeople } from "@/lib/data/birthday";
import { WeekView } from "./WeekView";
import { getTimeZone } from "@/lib/timezone-server";
import { getLocale } from "@/lib/locale";
import { todayDateInTz } from "@/lib/timezone";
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
  const v = (await searchParams).v;
  return <WeekContent v={typeof v === "string" ? v : null} />;
}

/** Veckan med dina uppgifter. Privat cache: kan förhämtas när man för musen över Veckoplan i menyn. */
async function WeekContent({ v }: { v: string | null }) {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(() => renderWeek({ v }));
}

async function renderWeek({ v }: { v: string | null }) {
  const [tz, locale] = await Promise.all([getTimeZone(), getLocale()]);
  const today = todayDateInTz(tz); // användarens lokala datum
  const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const weekStart = startOfWeek(m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : today);
  // Händelser från Google Kalender hämtas av veckovyn i webbläsaren (alltid färska)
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
      projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))}
      demo={!isSupabaseConfigured}
      people={people}
      locale={locale}
    />
  );
}
