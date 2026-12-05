import { Suspense } from "react";
import { GridSkeleton } from "@/components/Skeletons";
import Link from "next/link";
import { connection } from "next/server";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import {
  getCommentSuggestions,
  getMyFlex,
  getPendingTime,
  getProjectsWithTasks,
  getWeekTime,
  type FlexBalance,
} from "@/lib/data/time";
import { PendingTime } from "./PendingTime";
import { getWeeklyHours } from "@/lib/settings";
import { TimeSettings } from "./TimeSettings";
import { getCurrentProfile } from "@/lib/auth";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { getAbsenceToDecide, getMyAbsence, getMyVacation } from "@/lib/data/absence";
import { daySummaryEnabled } from "@/lib/daySummary";
import { AbsenceRequest } from "./AbsenceRequest";
import { AbsenceList } from "./AbsenceList";
import { WeekBoard, type WeekDay } from "./WeekBoard";
import { fmtHours } from "@/lib/format";
import { holidayName } from "@/lib/holidays";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";

export const metadata = { title: "Tidrapportering · Hilltop" };

const DAY_NAMES = ["Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag", "Söndag"];

const signed = (h: number) => `${h > 0 ? "+" : h < 0 ? "−" : ""}${fmtHours(Math.abs(h)).replace("–", "0 h")}`;

export default function Page({ searchParams }: PageProps<"/tidrapportering">) {
  return (
    <Suspense fallback={<div className="page"><GridSkeleton /></div>}>
      <TimeWeek searchParams={searchParams} />
    </Suspense>
  );
}

async function TimeWeek({ searchParams }: Pick<PageProps<"/tidrapportering">, "searchParams">) {
  await connection();
  const { vecka } = await searchParams;
  const today = todayDateInTz(await getTimeZone()); // användarens lokala datum
  const picked = typeof vecka === "string" && /^\d{4}-\d{2}-\d{2}$/.test(vecka) ? new Date(`${vecka}T12:00`) : today;
  const weekStart = startOfWeek(Number.isNaN(picked.getTime()) ? today : picked);
  const todayISO = toISODate(today);
  const [entries, projects, weeklyHours, pending, profile, absence, toDecide, summaryOn, vacation] = await Promise.all([
    getWeekTime(weekStart),
    getProjectsWithTasks(),
    getWeeklyHours(),
    getPendingTime(),
    getCurrentProfile(),
    getMyAbsence(weekStart),
    getAbsenceToDecide(),
    daySummaryEnabled(),
    getMyVacation(),
  ]);
  const [commented, flex] = await Promise.all([
    getCommentSuggestions(weekStart, entries),
    getMyFlex(weeklyHours / 5),
  ]);
  // Föreslå inte ett ärende som redan väntar under "Att godkänna" samma dag
  const suggestions = commented.filter((s) => !pending.some((p) => p.task_id === s.task_id && p.date === s.date));
  const dailyHours = weeklyHours / 5;
  const isAdmin = profile?.role === "admin";
  const isCurrentWeek = toISODate(weekStart) === toISODate(startOfWeek(today));

  const days: WeekDay[] = DAY_NAMES.map((name, i) => {
    const date = addDays(weekStart, i);
    const iso = toISODate(date);
    const list = entries.filter((e) => e.date === iso);
    const weekend = i >= 5;
    const holiday = holidayName(iso);
    // Röd dag: ingen tid behövs, så frånvaro räknas inte heller
    const away = weekend || holiday ? [] : absence.week.filter((a) => a.start_date <= iso && a.end_date >= iso);
    const awayHours = Math.min(dailyHours, away.reduce((s, a) => s + (a.hours_per_day ?? dailyHours), 0));
    return {
      name,
      label: date.toLocaleDateString("sv-SE", { day: "numeric", month: "short" }),
      iso,
      holiday,
      // Röd dag på en vardag fylls i automatiskt med en hel arbetsdag
      holidayHours: holiday && !weekend ? dailyHours : 0,
      list,
      away,
      awayHours,
      total: list.reduce((s, e) => s + e.hours, 0),
      weekend,
    };
  });
  const weekTotal = days.reduce((s, d) => s + d.total + d.holidayHours, 0);
  const workedTotal = days.reduce((s, d) => s + d.total, 0);
  const weekAway = days.reduce((s, d) => s + d.awayHours, 0);
  const redWeekdays = days.filter((d) => d.holidayHours > 0).length;
  const target = Math.max(0, weeklyHours - weekAway);
  const billableHours = entries.filter((e) => e.billable && e.project_id).reduce((s, e) => s + e.hours, 0);
  const link = (offset: number) => `/tidrapportering?vecka=${toISODate(addDays(weekStart, offset))}`;
  const navBtn = "rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink";

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${weekStart.toLocaleDateString("sv-SE", { day: "numeric", month: "short" })} – ${addDays(weekStart, 6).toLocaleDateString("sv-SE", { day: "numeric", month: "short" })}`}
        title={`Vecka ${isoWeekNumber(weekStart)}`}
        actions={
          <>
            <Link href={link(-7)} aria-label="Förra veckan" title="Förra veckan" className={navBtn}>
              <ChevronLeft size={16} />
            </Link>
            <Link
              href="/tidrapportering"
              aria-label="Denna vecka"
              title="Denna vecka"
              aria-current={isCurrentWeek ? "date" : undefined}
              className={`${navBtn} ${isCurrentWeek ? "text-primary" : ""}`}
            >
              <CalendarDays size={16} />
            </Link>
            <Link href={link(7)} aria-label="Nästa vecka" title="Nästa vecka" className={navBtn}>
              <ChevronRight size={16} />
            </Link>
            {isAdmin && <TimeSettings weeklyHours={weeklyHours} />}
            <span className="ml-2">
              <AbsenceRequest todayISO={todayISO} dailyHours={dailyHours} vacation={vacation} />
            </span>
          </>
        }
      />

      <WeekStats total={weekTotal} worked={workedTotal} target={target} redWeekdays={redWeekdays} billable={billableHours} flex={flex} />

      <PendingTime items={pending} projects={projects} />

      <WeekBoard days={days} todayISO={todayISO} dailyHours={dailyHours} projects={projects} suggestions={suggestions} summaryOn={summaryOn} />

      <AbsenceList mine={absence.year} toDecide={toDecide} vacation={vacation} todayISO={todayISO} dailyHours={dailyHours} />
    </div>
  );
}

function WeekStats({
  total,
  worked,
  target,
  redWeekdays,
  billable,
  flex,
}: {
  total: number;
  /** Registrerad tid utan röda dagar – grund för debiterbart */
  worked: number;
  target: number;
  redWeekdays: number;
  billable: number;
  flex: FlexBalance | null;
}) {
  const diff = total - target;
  const pct = worked ? Math.round((billable / worked) * 100) : 0;
  const tile = "flex flex-col rounded-xl border border-line bg-surface px-4 py-3";
  return (
    <section aria-label="Veckan i siffror" className="mb-8 space-y-3">
      <dl className="grid grid-cols-3 gap-3">
        <div className={tile}>
          <dt className="text-xs text-muted">Registrerat</dt>
          <dd className="mt-0.5 text-xl font-medium tabular-nums">
            {fmtHours(total).replace("–", "0 h")}
            <span className="text-sm font-normal text-muted">
              {" "}
              av {fmtHours(target)}
              {diff < 0 && ` (${fmtHours(-diff)} kvar)`}
            </span>
            {diff > 0 && <span className="text-sm font-normal text-leaf-900"> ({signed(diff)} över)</span>}
          </dd>
          {diff > 0 && <dd className="mt-1 text-xs text-leaf-900">Det som är över går till flex</dd>}
          {redWeekdays > 0 && (
            <dd className="text-xs text-epic-red-fg">
              Varav {redWeekdays === 1 ? "1 röd dag" : `${redWeekdays} röda dagar`} ({fmtHours(total - worked)}), ifyllt automatiskt
            </dd>
          )}
          <dd className="mt-auto pt-3" aria-hidden>
            <div className="h-2 overflow-hidden rounded-full bg-subtle">
              <div className="h-full bg-leaf-700" style={{ width: `${target ? Math.min(100, (total / target) * 100) : total ? 100 : 0}%` }} />
            </div>
          </dd>
        </div>
        <div className={tile}>
          <dt className="text-xs text-muted">Debiterbart</dt>
          <dd className="mt-0.5 text-xl font-medium tabular-nums">{worked ? `${pct} %` : "–"}</dd>
          <dd className="text-xs text-muted">{worked ? `${fmtHours(billable).replace("–", "0 h")} av ${fmtHours(worked)}` : "Ingen tid än"}</dd>
          {worked > 0 && (
            <dd className="mt-auto pt-3" aria-hidden>
              <div className="h-2 overflow-hidden rounded-full bg-subtle">
                <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
              </div>
            </dd>
          )}
        </div>
        <div className={tile}>
          <dt className="text-xs text-muted">Flexsaldo</dt>
          <dd className={`mt-0.5 text-xl font-medium tabular-nums ${flex && flex.balance < 0 ? "text-sun-900" : flex && flex.balance > 0 ? "text-leaf-900" : ""}`}>
            {flex ? signed(flex.balance) : "–"}
          </dd>
          {!flex?.since && <dd className="text-xs text-muted">Räknas när du har registrerat tid</dd>}
        </div>
      </dl>

    </section>
  );
}
