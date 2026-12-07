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
import { WeekView } from "./WeekView";
import { ViewToggle } from "./ViewToggle";
import { PageHeader } from "@/components/PageHeader";
import { getCurrentProfile } from "@/lib/auth";
import { getMyWork } from "@/lib/data/myWork";
import { MyWorkList } from "../mitt-arbete/MyWorkList";
import { PersonSwitcher } from "../mitt-arbete/PersonSwitcher";
import { getTimeZone } from "@/lib/timezone-server";
import { dayRangeUtc, todayDateInTz } from "@/lib/timezone";

export const metadata = { title: "Veckoplan · Hilltop" };

const DAY_NAMES = ["Mån", "Tis", "Ons", "Tor", "Fre"];

type SP = Promise<{ v?: string; vy?: string; person?: string | string[] }>;

export default function VeckoplanPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<div className="page"><GridSkeleton /></div>}>
      <Switch searchParams={searchParams} />
    </Suspense>
  );
}

async function Switch({ searchParams }: { searchParams: SP }) {
  const { vy } = await searchParams;
  return vy === "lista" ? <MyWork searchParams={searchParams} /> : <Week searchParams={searchParams} />;
}

/** Listvyn: mina ärenden (tidigare "Mitt arbete"). */
async function MyWork({ searchParams }: { searchParams: SP }) {
  const [{ person }] = await Promise.all([searchParams, connection()]);
  const [me, people] = await Promise.all([getCurrentProfile(), getPeople()]);
  const isLead = me?.role === "admin" || me?.role === "projektledare";
  // Bara projektledare/admin får titta på andras arbete
  const viewed = isLead && typeof person === "string" ? people.find((p) => p.id === person) : undefined;
  const userId = viewed?.id ?? me?.id ?? "";
  const { cards, epics } = userId ? await getMyWork(userId) : { cards: [], epics: [] };

  return (
    <div className="page">
      <PageHeader
        title="Veckoplan"
        actions={
          <>
            <ViewToggle view="lista" />
            {isLead && <PersonSwitcher people={people} value={viewed?.id ?? ""} />}
          </>
        }
      />
      <MyWorkList key={userId} cards={cards} epics={epics} people={people} meId={me?.id ?? null} />
    </div>
  );
}

async function Week({ searchParams }: { searchParams: SP }) {
  await connection(); // rendera vid varje besök, så "idag" alltid stämmer
  const tz = await getTimeZone();
  const today = todayDateInTz(tz); // användarens lokala datum
  const v = (await searchParams).v;
  const m = v?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const weekStart = startOfWeek(m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : today);
  const [ownTasks, events, projects, people, absence] = await Promise.all([
    getWeekTasks(weekStart),
    getCalendarEvents(new Date(dayRangeUtc(toISODate(weekStart), tz).from), new Date(dayRangeUtc(toISODate(addDays(weekStart, 4)), tz).to)),
    getProjects(),
    getPeople(),
    getMyAbsence(weekStart),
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
      viewToggle={<ViewToggle view="kalender" />}
    />
  );
}
