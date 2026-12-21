"use client";

import { EmptyState } from "@/components/EmptyState";
import { openAbsence } from "@/lib/dockEvents";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Baby, CalendarOff, Check, HeartPulse, Palmtree, Thermometer, X, type LucideIcon } from "lucide-react";
import { cancelAbsence, decideAbsence } from "@/lib/actions/absence";
import { isWorkday } from "@/lib/holidays";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, ABSENCE_STYLE, longDate, type Absence, type AbsenceKind, type VacationBalance } from "@/lib/absence";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import { RollingNumber } from "@/components/RollingNumber";

const short = (iso: string, locale: Locale) => new Date(iso + "T12:00").toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" });
export const absenceRange = (a: Absence, locale: Locale = "sv") =>
  a.start_date === a.end_date ? short(a.start_date, locale) : `${short(a.start_date, locale)} – ${short(a.end_date, locale)}`;
export const absenceAmount = (a: Absence, locale: Locale = "sv") =>
  a.hours_per_day == null ? t(locale, "hela dagar") : t(locale, "{n} h/dag", { n: String(a.hours_per_day).replace(".", ",") });

const STATUS_STYLE: Record<Absence["status"], string> = {
  pending: "bg-subtle text-ink-2",
  approved: "bg-leaf-100 text-leaf-900",
  rejected: "bg-subtle text-muted line-through",
};

const days = (n: number, locale: Locale) => t(locale, n === 1 ? "{n} dag" : "{n} dagar", { n: String(Math.round(n * 10) / 10).replace(".", ",") });

const KIND_ICON: Record<AbsenceKind, LucideIcon> = { semester: Palmtree, sjuk: Thermometer, vab: HeartPulse, foraldraledighet: Baby, ledighet: CalendarOff };

/** Arbetsdagar (andel av dag om del av dag) som en frånvaro tar mellan två datum (inklusive). Röda dagar räknas inte. */
function weekdaysInPeriod(a: Absence, from: string, to: string, dailyHours: number) {
  let n = 0;
  const end = new Date(`${a.end_date}T12:00`);
  for (let d = new Date(`${a.start_date}T12:00`); d <= end; d.setDate(d.getDate() + 1)) {
    const iso = d.toLocaleDateString("sv-SE");
    if (iso >= from && iso <= to && isWorkday(iso)) n++;
  }
  return n * (a.hours_per_day == null ? 1 : Math.min(a.hours_per_day / dailyHours, 1));
}

const SUMMARY_KINDS: AbsenceKind[] = ["sjuk", "vab", "foraldraledighet", "ledighet"];

/**
 * Min frånvaro – för admin: andras som väntar på beslut, sedan två egna sektioner:
 * semester (följer semesterperioden) och övrig frånvaro (sjuk, VAB m.m., följer kalenderåret – valbart).
 */
export function AbsenceList({
  vacationItems,
  yearItems,
  toDecide,
  vacation,
  vacationPeriod,
  year,
  currentYear,
  todayISO,
  dailyHours,
}: {
  /** Semester inom nuvarande semesterperiod */
  vacationItems: Absence[];
  /** Sjuk, VAB, föräldraledighet och ledighet inom det valda kalenderåret */
  yearItems: Absence[];
  toDecide: Absence[] | null;
  vacation: VacationBalance | null;
  /** Semesterperioden som semesterkortet gäller för */
  vacationPeriod: { start: string; end: string };
  /** Valt kalenderår för den andra sektionen */
  year: number;
  currentYear: number;
  todayISO: string;
  dailyHours: number;
}) {
  const tr = useT();
  const locale = useLocale();
  const router = useRouter();
  const calStart = `${year}-01-01`;
  const calEnd = `${year}-12-31`;
  const counted = yearItems.filter((a) => a.status === "approved");
  const perKind = SUMMARY_KINDS.map((k) => ({ kind: k, days: counted.filter((a) => a.kind === k).reduce((s, a) => s + weekdaysInPeriod(a, calStart, calEnd, dailyHours), 0) }));
  const years = Array.from({ length: 6 }, (_, i) => currentYear - i);
  return (
    <div className="mt-10 grid gap-8">
      {toDecide && toDecide.length > 0 && (
        <Section title={tr("Ledighet att besluta om")} count={toDecide.length}>
          {toDecide.map((a) => (
            <DecideRow key={a.id} item={a} />
          ))}
        </Section>
      )}

      {/* Smal vy: frånvaro med sin lista, sedan semester med sin. Bred vy: två kolumner. */}
      <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2 lg:gap-y-8">
        <section aria-label={tr("Frånvaro {year}", { year })} className="flex flex-col lg:col-start-1 lg:row-start-1">
          <h2 className="mb-3 flex flex-wrap items-center gap-x-2 font-medium lg:h-7">
            {tr("Frånvaro")}
            <select
              value={year}
              onChange={(e) => router.push(`?ar=${e.target.value}`, { scroll: false })}
              aria-label={tr("Välj år")}
              className="h-7 rounded-lg border border-line bg-surface px-2 text-sm font-normal outline-none focus:border-primary"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </h2>
          <dl className="grid flex-1 grid-cols-2 gap-3">
            {perKind.map((p) => (
              <div key={p.kind} className="rounded-xl border border-line bg-surface px-4 py-3">
                <dt className="flex items-start gap-1.5 text-xs text-muted">
                  <Icon kind={p.kind} />
                  <span className="min-w-0 hyphens-manual">{tr(ABSENCE_LABEL[p.kind])}</span>
                </dt>
                <dd className="mt-0.5 text-xl font-medium tabular-nums">{p.days ? <RollingNumber value={days(p.days, locale)} /> : <span className="text-muted">–</span>}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-label={tr("Ansökningar, frånvaro {year}", { year })} className="lg:col-start-1 lg:row-start-2">
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">{tr("Ansökningar")}</h3>
          <Requests items={yearItems} todayISO={todayISO} />
        </section>

        <section className="mt-4 flex flex-col lg:col-start-2 lg:row-start-1 lg:mt-0" aria-label={tr("Semester {from} – {to}", { from: longDate(vacationPeriod.start, locale), to: longDate(vacationPeriod.end, locale) })}>
          <h2 className="mb-3 flex flex-wrap items-center gap-x-2 font-medium lg:h-7">
            {tr("Semesterperiod")}
            <span className="font-normal text-muted">
              {longDate(vacationPeriod.start, locale)} – {longDate(vacationPeriod.end, locale)}
            </span>
          </h2>
          <div className="flex min-h-32 flex-1 flex-col items-center justify-center rounded-xl border border-line bg-surface px-6 py-5 text-center">
            <dt className="flex items-center gap-1.5 text-sm text-muted">
              <Palmtree size={16} className="shrink-0" aria-hidden />
              {tr("Semester kvar")}
            </dt>
            <dd className={`mt-1 text-4xl font-medium tabular-nums ${vacation && vacation.remaining <= 0 ? "text-alert" : ""}`}>
              {vacation ? <RollingNumber value={String(Math.round(Math.max(vacation.remaining, 0) * 10) / 10).replace(".", ",")} /> : "–"}
              {vacation && <span className="text-base font-normal text-muted"> {tr("av {n}", { n: String(vacation.total).replace(".", ",") })}</span>}
            </dd>
          </div>
        </section>

        <section aria-label={tr("Ansökningar, semester")} className="lg:col-start-2 lg:row-start-2">
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">{tr("Ansökningar")}</h3>
          <Requests items={vacationItems} todayISO={todayISO} />
        </section>
      </div>
    </div>
  );
}

/** Egna ansökningar – eller en tom ruta som säger att det inte finns några än */
function Requests({ items, todayISO }: { items: Absence[]; todayISO: string }) {
  const tr = useT();
  if (items.length === 0)
    return <EmptyState action={{ label: tr("Ansök om frånvaro"), onClick: openAbsence }}>{tr("Inga ansökningar än.")}</EmptyState>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {items.map((a) => (
        <MineRow key={a.id} item={a} todayISO={todayISO} />
      ))}
    </ul>
  );
}

function Icon({ kind }: { kind: AbsenceKind }) {
  const I = KIND_ICON[kind];
  return <I size={14} className="mt-[0.1em] shrink-0" aria-hidden />;
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
        {title}
        {count ? <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium normal-case tracking-normal text-on-primary">{count}</span> : null}
      </h2>
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{children}</ul>
    </section>
  );
}

function Kind({ item, compact }: { item: Absence; compact?: boolean }) {
  const tr = useT();
  return (
    <span className={compact ? "shrink-0" : "w-32 shrink-0"}>
      <span className={`inline-block rounded px-1.5 py-px text-[11px] font-medium ${ABSENCE_STYLE[item.kind]}`}>{tr(ABSENCE_LABEL[item.kind])}</span>
    </span>
  );
}

function MineRow({ item, todayISO }: { item: Absence; todayISO: string }) {
  const tr = useT();
  const locale = useLocale();
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (gone) return null;
  const past = item.end_date < todayISO;
  const selfApproved = item.kind === "sjuk" || item.kind === "vab";
  const canRemove = item.status === "pending" || (selfApproved && !past);
  const remove = () =>
    startTransition(async () => {
      const res = await cancelAbsence(item.id);
      if (res.error) setError(res.error);
      else setGone(true);
    });
  return (
    <li className={`flex cursor-default items-center gap-x-2 gap-y-1 px-4 py-2.5 ${pending ? "opacity-60" : ""} ${past ? "text-muted" : ""}`}>
      <Kind item={item} compact />
      <span className="min-w-0 truncate text-sm">{absenceRange(item, locale)}</span>
      {item.hours_per_day != null && <span className="shrink-0 text-sm text-muted">{absenceAmount(item, locale)}</span>}
      <span className="min-w-0 flex-1" />
      {!selfApproved && (
        <span className={`shrink-0 rounded px-1.5 py-px text-[11px] font-medium ${STATUS_STYLE[item.status]}`}>{tr(ABSENCE_STATUS_LABEL[item.status])}</span>
      )}
      {canRemove && (
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          aria-label={tr("Ta bort")}
          title={tr("Ta bort")}
          className="shrink-0 rounded-md p-1 text-muted hover:bg-subtle hover:text-alert disabled:cursor-not-allowed"
        >
          <X size={16} />
        </button>
      )}
      {error && <p role="alert" className="w-full text-xs text-alert">{error}</p>}
    </li>
  );
}

function DecideRow({ item }: { item: Absence }) {
  const tr = useT();
  const locale = useLocale();
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const decide = (approve: boolean) =>
    startTransition(async () => {
      const res = await decideAbsence(item.id, approve);
      if (res.error) setError(res.error);
      else setDone(approve ? tr("Godkänd") : tr("Nekad"));
    });

  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${pending ? "opacity-60" : ""}`}>
      <span className="w-36 shrink-0 truncate text-sm font-medium">{item.person ?? tr("Okänd")}</span>
      <Kind item={item} />
      <span className="text-sm">{absenceRange(item, locale)}</span>
      <span className="text-sm text-muted">{absenceAmount(item, locale)}</span>
      <span className="flex-1" />
      {done ? (
        <span className="text-sm text-muted">{done}</span>
      ) : (
        <span className="flex gap-1">
          <button
            type="button"
            onClick={() => decide(false)}
            disabled={pending}
            aria-label={tr("Neka")}
            title={tr("Neka")}
            className="rounded-md border border-line p-1 text-muted hover:bg-subtle hover:text-ink"
          >
            <X size={15} />
          </button>
          <button
            type="button"
            onClick={() => decide(true)}
            disabled={pending}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            <Check size={14} />
            {tr("Godkänn")}
          </button>
        </span>
      )}
      {item.note && <p className="w-full text-xs text-muted">{item.note}</p>}
      {error && <p role="alert" className="w-full text-xs text-alert">{error}</p>}
    </li>
  );
}
