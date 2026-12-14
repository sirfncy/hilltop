import { Suspense, cache } from "react";
import { TimeSkeleton } from "@/components/Skeletons";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { PageHeader } from "@/components/PageHeader";
import {
  getCommentSuggestions,
  getMyFlex,
  getPendingTime,
  getProjectsWithTasks,
  getWeekTime,
  getWorkTypes,
  type FlexBalance,
} from "@/lib/data/time";
import { getMyTimers } from "@/lib/actions/tasks";
import { ActiveTimers } from "./ActiveTimers";
import { WORK_ROLE_DEFAULT_TYPE } from "@/lib/workTypes";
import type { WorkRole } from "@/lib/types";
import { getHalfDayBeforeHoliday, getVacationMonth, getWeeklyHours } from "@/lib/settings";
import { TimeSettings } from "./TimeSettings";
import { getCurrentProfile } from "@/lib/auth";
import { addDays, isoWeekNumber, startOfWeek, toISODate } from "@/lib/week";
import { vacationPeriod } from "@/lib/absence";
import { getAbsenceToDecide, getMyAbsence, getMyVacation } from "@/lib/data/absence";
import { daySummaryEnabled } from "@/lib/daySummary";
import { AbsenceRequest } from "./AbsenceRequest";
import { ClaudeDay } from "./ClaudeDay";
import { getLocale } from "@/lib/locale";
import { AbsenceList } from "./AbsenceList";
import { WeekBoard, type WeekDay } from "./WeekBoard";
import { WeekNav } from "./WeekNav";
import { fmtHours } from "@/lib/format";
import { isNonBillable } from "@/lib/billing";
import { holidayName, isHolidayEve } from "@/lib/holidays";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { dateLocale, t, type Locale } from "@/lib/i18n";

export const metadata = { title: "Tidrapportering · Hilltop" };

const DAY_NAMES = ["Måndag", "Tisdag", "Onsdag", "Torsdag", "Fredag", "Lördag", "Söndag"];

// Samma projektlista används av flera delar av sidan – hämta den bara en gång per sidladdning
const projectsOnce = cache(getProjectsWithTasks);

const signed = (h: number) => `${h > 0 ? "+" : h < 0 ? "−" : ""}${fmtHours(Math.abs(h)).replace("–", "0 h")}`;
// Flexsaldo visas bara i heltimmar – avrunda först, så att t.ex. −0,4 h blir "0 h" och inte "−0 h"
const wholeHours = (h: number) => Math.round(h) || 0;
const signedWhole = (h: number) => {
  const r = wholeHours(h);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r)} h`;
};

export default function Page({ searchParams }: PageProps<"/tidrapportering">) {
  return (
    <Suspense fallback={<div className="page"><TimeSkeleton /></div>}>
      <TimeWeek searchParams={searchParams} />
    </Suspense>
  );
}

async function TimeWeek({ searchParams }: Pick<PageProps<"/tidrapportering">, "searchParams">) {
  const { vecka, ar } = await searchParams;
  return <TimeWeekContent vecka={typeof vecka === "string" ? vecka : null} ar={typeof ar === "string" ? ar : null} />;
}

/** Veckans tid. Privat cache: kan förhämtas när man för musen över Tidrapportering i menyn. */
async function TimeWeekContent({ vecka, ar }: { vecka: string | null; ar: string | null }) {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(() => renderTimeWeek({ vecka, ar }));
}

async function renderTimeWeek({ vecka, ar }: { vecka: string | null; ar: string | null }) {
  const today = todayDateInTz(await getTimeZone()); // användarens lokala datum
  const picked = vecka && /^\d{4}-\d{2}-\d{2}$/.test(vecka) ? new Date(`${vecka}T12:00`) : today;
  const weekStart = startOfWeek(Number.isNaN(picked.getTime()) ? today : picked);
  const todayISO = toISODate(today);
  const currentYear = Number(todayISO.slice(0, 4));
  const year = ar && /^\d{4}$/.test(ar) ? Math.min(currentYear, Number(ar)) : currentYear;
  // Allt hämtas samtidigt. Bara förslagen (kommentarer) beror på veckans tid, och flex på arbetstiden –
  // de väntar på sitt eget underlag i stället för på hela den första omgången.
  const weeklyHoursP = getWeeklyHours();
  const entriesP = getWeekTime(weekStart);
  const [entries, projects, weeklyHours, pending, profile, absence, toDecide, claudeOn, vacation, commented, flex, locale, vacationMonth, halfEve, workTypes, timers] =
    await Promise.all([
      entriesP,
      projectsOnce(),
      weeklyHoursP,
      getPendingTime(true),
      getCurrentProfile(),
      getMyAbsence(weekStart, year),
      getAbsenceToDecide(),
      daySummaryEnabled(),
      getMyVacation(),
      entriesP.then((e) => getCommentSuggestions(weekStart, e)),
      weeklyHoursP.then((h) => getMyFlex(h / 5)),
      getLocale(),
      getVacationMonth(),
      getHalfDayBeforeHoliday(),
      getWorkTypes(),
      getMyTimers(),
    ]);
  // Föreslå inte ett ärende som redan väntar under "Att godkänna" samma dag
  const suggestions = commented.filter((s) => !pending.some((p) => p.task_id === s.task_id && p.date === s.date));
  // Förvald arbetstyp utifrån din arbetsroll (t.ex. Backend → backend)
  const defaultWorkTypeId =
    profile?.work_role && WORK_ROLE_DEFAULT_TYPE[profile.work_role as WorkRole]
      ? (workTypes.find((w) => w.key === WORK_ROLE_DEFAULT_TYPE[profile.work_role as WorkRole])?.id ?? null)
      : null;
  const dailyHours = weeklyHours / 5;
  const vp = vacationPeriod(todayISO, vacationMonth);
  const period = vacation ? { start: vacation.periodStart, end: vacation.periodEnd } : vp;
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
    // Ledig halvdag innan röd dag: halva dagen fylls i automatiskt
    const eveHours = halfEve && !weekend && isHolidayEve(iso) ? dailyHours / 2 : 0;
    // Bara godkänd frånvaro sänker dagens mål – samma regel som flexsaldot, så "över/under" stämmer med flexen.
    // Ansökningar som väntar visas ändå på dagen.
    const awayHours = Math.min(
      dailyHours - eveHours,
      away.filter((a) => a.status === "approved").reduce((s, a) => s + (a.hours_per_day ?? dailyHours), 0),
    );
    return {
      name: t(locale, name),
      label: date.toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" }),
      iso,
      holiday,
      // Röd dag på en vardag fylls i automatiskt med en hel arbetsdag
      holidayHours: holiday && !weekend ? dailyHours : 0,
      eveHours,
      list,
      away,
      awayHours,
      total: list.reduce((s, e) => s + e.hours, 0),
      weekend,
    };
  });
  const weekTotal = days.reduce((s, d) => s + d.total, 0);
  const workedTotal = days.reduce((s, d) => s + d.total, 0);
  const weekAway = days.reduce((s, d) => s + d.awayHours, 0);
  // Röda dagar på vardagar minskar veckans mål i stället för att fyllas i
  const weekHoliday = days.reduce((s, d) => s + d.holidayHours + d.eveHours, 0);
  const target = Math.max(0, weeklyHours - weekAway - weekHoliday);
  // Samma regel som "Ej deb."-märkningen på raden: 0 kr i timpris räknas inte som debiterbart
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const billableHours = entries
    .filter((e) => e.billable && e.project_id && !isNonBillable(projectById.get(e.project_id), e.subproject_id))
    .reduce((s, e) => s + e.hours, 0);

  return (
    <div className="page">
      <PageHeader
        eyebrow={`${weekStart.toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" })} – ${addDays(weekStart, 6).toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" })}`}
        title={t(locale, "Vecka {n}", { n: isoWeekNumber(weekStart) })}
        actions={
          <>
            {claudeOn && (
              <span className="mr-2">
                <ClaudeDay todayISO={todayISO} projects={projects} suggestions={suggestions} workTypes={workTypes} defaultWorkTypeId={defaultWorkTypeId} locale={locale} />
              </span>
            )}
            <WeekNav prev={toISODate(addDays(weekStart, -7))} next={toISODate(addDays(weekStart, 7))} isCurrentWeek={isCurrentWeek} />
            {isAdmin && <TimeSettings weeklyHours={weeklyHours} vacationMonth={vacationMonth} halfDayBeforeHoliday={halfEve} />}
            <span className="ml-2">
              <AbsenceRequest todayISO={todayISO} dailyHours={dailyHours} vacation={vacation} />
            </span>
          </>
        }
      />

      <div>
      <ActiveTimers timers={timers} projects={projects} />
      <WeekStats total={weekTotal} worked={workedTotal} target={target} billable={billableHours} flex={flex} locale={locale} />

      <WeekBoard
        days={days}
        todayISO={todayISO}
        dailyHours={dailyHours}
        projects={projects}
        suggestions={suggestions}
        pending={pending}
        workTypes={workTypes}
        defaultWorkTypeId={defaultWorkTypeId}
      />

      <AbsenceList
        vacationItems={absence.vacation}
        yearItems={absence.year}
        toDecide={toDecide}
        vacation={vacation}
        vacationPeriod={period}
        year={year}
        currentYear={currentYear}
        todayISO={todayISO}
        dailyHours={dailyHours}
      />
      </div>
    </div>
  );
}

function WeekStats({
  total,
  worked,
  target,
  billable,
  flex,
  locale,
}: {
  total: number;
  /** Registrerad tid utan röda dagar – grund för debiterbart */
  worked: number;
  target: number;
  billable: number;
  flex: FlexBalance | null;
  locale: Locale;
}) {
  const tr = (text: string, vars?: Record<string, string | number>) => t(locale, text, vars);
  const diff = total - target;
  const pct = worked ? Math.round((billable / worked) * 100) : 0;
  const tile = "flex flex-col rounded-xl border border-line bg-surface px-4 py-3";
  return (
    <section aria-label={tr("Veckan i siffror")} className="mb-8 space-y-3">
      <dl className="grid grid-cols-3 gap-3">
        <div className={tile}>
          <dt className="text-xs text-muted">{tr("Registrerat")}</dt>
          <dd className="mt-1 text-3xl font-medium tabular-nums">
            {big(fmtHours(total).replace("–", "0 h"))}
            <span className="text-sm font-normal text-muted">
              {" "}
              {tr("av {n}", { n: fmtHours(target) })}
            </span>
            {diff > 0 && <span className="text-sm font-normal text-primary"> ({tr("{n} över", { n: signed(diff) })})</span>}
          </dd>
          {diff < 0 && <dd className="text-xs text-muted">{tr("({n} kvar)", { n: fmtHours(-diff) })}</dd>}
          {diff > 0 && <dd className="mt-1 text-xs text-primary">{tr("Det som är över går till flex")}</dd>}
        </div>
        <div className={tile}>
          <dt className="text-xs text-muted">{tr("Debiterbart")}</dt>
          <dd className="mt-1 text-3xl font-medium tabular-nums">{worked ? big(`${pct} %`) : "–"}</dd>
          {worked > 0 && <dd className="text-xs text-muted">{tr("({a} av {b})", { a: fmtHours(billable).replace("–", "0 h"), b: fmtHours(worked) })}</dd>}
        </div>
        <div className={tile}>
          <dt className="text-xs text-muted">{tr("Flexsaldo")}</dt>
          <dd className={`mt-1 text-3xl font-medium tabular-nums ${flex && wholeHours(flex.balance) < 0 ? "text-sun-900" : flex && wholeHours(flex.balance) > 0 ? "text-primary" : ""}`}>
            {flex ? big(signedWhole(flex.balance)) : "–"}
          </dd>
          {!flex?.since && <dd className="text-xs text-muted">{tr("Räknas när du har registrerat tid")}</dd>}
        </div>
      </dl>

    </section>
  );
}

/** Stor siffra med mindre enhet: "32 h" → 32 + liten "h". */
function big(text: string) {
  const m = text.match(/^(.*?)\s?(h|%)$/);
  if (!m) return text;
  return (
    <>
      {m[1]}
      <span className="ml-1 text-lg font-normal">{m[2]}</span>
    </>
  );
}
