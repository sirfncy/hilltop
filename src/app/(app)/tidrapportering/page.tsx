import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { ChevronLeft, ChevronRight, CalendarCheck, Palmtree } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getPendingTime, getProjectsWithTasks, getWeekTime, type TimeEntry } from "@/lib/data/time";
import { PendingTime } from "./PendingTime";
import { getDailyHours } from "@/lib/settings";
import { NewTimeEntry } from "./NewTimeEntry";
import { TimeSettings } from "./TimeSettings";
import { getCurrentProfile } from "@/lib/auth";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, getAbsenceToDecide, getMyAbsence, type Absence } from "@/lib/data/absence";
import { daySummaryEnabled } from "@/lib/daySummary";
import { AbsenceRequest } from "./AbsenceRequest";
import { AbsenceList } from "./AbsenceList";

export const metadata = { title: "Tidrapportering · Hilltop" };

const DAY_NAMES = ["Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag", "Söndag"];

const fmt = (h: number) => (h === 0 ? "–" : `${Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, "").replace(".", ",")} h`);

export default function Page({ searchParams }: PageProps<"/tidrapportering">) {
  return (
    <Suspense fallback={<div className="px-10 py-10 text-muted">Laddar tid…</div>}>
      <TimeWeek searchParams={searchParams} />
    </Suspense>
  );
}

async function TimeWeek({ searchParams }: Pick<PageProps<"/tidrapportering">, "searchParams">) {
  await connection();
  const { vecka } = await searchParams;
  const picked = typeof vecka === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vecka) ? new Date(`${vecka}T12:00`) : new Date();
  const weekStart = startOfWeek(Number.isNaN(picked.getTime()) ? new Date() : picked);
  const todayISO = toISODate(new Date());
  const [entries, projects, dailyHours, pending, profile, absence, toDecide, summaryOn] = await Promise.all([
    getWeekTime(weekStart),
    getProjectsWithTasks(),
    getDailyHours(),
    getPendingTime(),
    getCurrentProfile(),
    getMyAbsence(weekStart),
    getAbsenceToDecide(),
    daySummaryEnabled(),
  ]);
  const isAdmin = profile?.role === "admin";

  const days = DAY_NAMES.map((name, i) => {
    const date = addDays(weekStart, i);
    const iso = toISODate(date);
    const list = entries.filter((e) => e.date === iso);
    const weekend = i >= 5;
    const away = weekend ? [] : absence.week.filter((a) => a.start_date <= iso && a.end_date >= iso);
    const awayHours = Math.min(dailyHours, away.reduce((s, a) => s + (a.hours_per_day ?? dailyHours), 0));
    return { name, date, iso, list, away, awayHours, total: list.reduce((s, e) => s + e.hours, 0), weekend };
  });
  const weekTotal = days.reduce((s, d) => s + d.total, 0);
  const link = (offset: number) => `/tidrapportering?vecka=${toISODate(addDays(weekStart, offset))}`;

  return (
    <div className="px-10 py-10">
      <PageHeader
        eyebrow={`${weekStart.toLocaleDateString("sv-SE", { day: "numeric", month: "short" })} – ${addDays(weekStart, 6).toLocaleDateString("sv-SE", { day: "numeric", month: "short" })}`}
        title={`Vecka ${isoWeekNumber(weekStart)}`}
        actions={
          <>
            <span className="mr-3 text-sm text-ink-2">
              Totalt <span className="font-medium text-ink">{fmt(weekTotal)}</span>
            </span>
            <Link href={link(-7)} aria-label="Förra veckan" className="rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink">
              <ChevronLeft size={16} />
            </Link>
            <Link href="/tidrapportering" className="rounded-md border border-line bg-surface px-2.5 py-1 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
              Denna vecka
            </Link>
            <Link href={link(7)} aria-label="Nästa vecka" className="rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink">
              <ChevronRight size={16} />
            </Link>
            {isAdmin && <TimeSettings dailyHours={dailyHours} />}
            <span className="ml-2 flex gap-2">
              <AbsenceRequest todayISO={todayISO} dailyHours={dailyHours} />
              <NewTimeEntry projects={projects} todayISO={todayISO} summaryOn={summaryOn} />
            </span>
          </>
        }
      />

      <PendingTime items={pending} projects={projects} />

      <ol className="max-w-3xl divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {days.map((d) => {
          const isToday = d.iso === todayISO;
          return (
            <li key={d.iso} className={`px-5 py-3.5 ${d.weekend && d.total === 0 ? "bg-subtle/50" : ""}`}>
              <div className="flex items-center gap-4">
                <div className="w-36 shrink-0">
                  <span className={`font-medium ${isToday ? "text-primary" : d.weekend ? "text-muted" : ""}`}>{d.name}</span>{" "}
                  <span className="text-sm text-muted">{d.date.toLocaleDateString("sv-SE", { day: "numeric", month: "short" })}</span>
                </div>
                {!d.weekend && (
                  <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
                    <div className="h-full bg-leaf-700" style={{ width: `${Math.min(100, (d.total / dailyHours) * 100)}%` }} />
                    <div className="h-full bg-line-strong" style={{ width: `${Math.min(100, (d.awayHours / dailyHours) * 100)}%` }} />
                  </div>
                )}
                {d.weekend && <div className="flex-1" />}
                <span className={`w-16 shrink-0 text-right tabular-nums ${d.total ? "font-medium" : "text-muted"}`}>{fmt(d.total)}</span>
              </div>
              {(d.list.length > 0 || d.away.length > 0) && (
                <ul className="mt-2 space-y-1 pl-40">
                  {d.away.map((a) => (
                    <Away key={a.id} item={a} dailyHours={dailyHours} />
                  ))}
                  {d.list.map((e) => (
                    <Entry key={e.id} entry={e} />
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      <AbsenceList mine={absence.upcoming} toDecide={toDecide} />
    </div>
  );
}

function Away({ item, dailyHours }: { item: Absence; dailyHours: number }) {
  return (
    <li className="flex items-center gap-2 text-sm text-ink-2">
      <Palmtree size={13} className="shrink-0 text-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {ABSENCE_LABEL[item.kind]}
        {item.status !== "approved" && <span className="text-muted"> · {ABSENCE_STATUS_LABEL[item.status].toLowerCase()}</span>}
      </span>
      <span className="shrink-0 tabular-nums text-muted">{fmt(item.hours_per_day ?? dailyHours)}</span>
    </li>
  );
}

function Entry({ entry }: { entry: TimeEntry }) {
  return (
    <li className="flex items-center gap-2 text-sm text-ink-2">
      {entry.auto && <CalendarCheck size={13} className="shrink-0 text-muted" aria-label="Från Veckoplan" />}
      {(entry.task_key ?? entry.project_code) && (
        <span className="shrink-0 rounded bg-leaf-100 px-1.5 py-px text-[11px] font-medium text-leaf-900">{entry.task_key ?? entry.project_code}</span>
      )}
      <span className="min-w-0 flex-1 truncate">
        {entry.auto ? entry.description : (entry.task_title ?? entry.project_name)}
        {!entry.auto && entry.description && <span className="text-muted"> · {entry.description}</span>}
      </span>
      <span className="shrink-0 tabular-nums text-muted">{fmt(entry.hours)}</span>
    </li>
  );
}
