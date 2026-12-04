"use client";

import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { cancelAbsence, decideAbsence } from "@/lib/actions/absence";
import { isWorkday } from "@/lib/holidays";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, ABSENCE_STYLE, ABSENCE_DOT, type Absence, type AbsenceKind, type VacationBalance } from "@/lib/absence";

const short = (iso: string) => new Date(iso + "T12:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" });
export const absenceRange = (a: Absence) => (a.start_date === a.end_date ? short(a.start_date) : `${short(a.start_date)} – ${short(a.end_date)}`);
export const absenceAmount = (a: Absence) => (a.hours_per_day == null ? "hela dagar" : `${String(a.hours_per_day).replace(".", ",")} h/dag`);

const STATUS_STYLE: Record<Absence["status"], string> = {
  pending: "bg-subtle text-ink-2",
  approved: "bg-leaf-100 text-leaf-900",
  rejected: "bg-subtle text-muted line-through",
};

const days = (n: number) => `${String(Math.round(n * 10) / 10).replace(".", ",")} ${n === 1 ? "dag" : "dagar"}`;

/** Arbetsdagar (andel av dag om del av dag) som en frånvaro tar under ett år. Röda dagar räknas inte. */
function weekdaysInYear(a: Absence, year: number, dailyHours: number) {
  let n = 0;
  const end = new Date(`${a.end_date}T12:00`);
  for (let d = new Date(`${a.start_date}T12:00`); d <= end; d.setDate(d.getDate() + 1)) {
    if (d.getFullYear() === year && isWorkday(d.toLocaleDateString("sv-SE"))) n++;
  }
  return n * (a.hours_per_day == null ? 1 : Math.min(a.hours_per_day / dailyHours, 1));
}

const SUMMARY_KINDS: AbsenceKind[] = ["sjuk", "vab", "foraldraledighet", "ledighet"];

/** Min frånvaro i år (semester kvar, sjukdagar m.m.) och – för admin/ekonomi – andras som väntar på beslut. */
export function AbsenceList({
  mine,
  toDecide,
  vacation,
  todayISO,
  dailyHours,
}: {
  mine: Absence[];
  toDecide: Absence[] | null;
  vacation: VacationBalance | null;
  todayISO: string;
  dailyHours: number;
}) {
  const year = Number(todayISO.slice(0, 4));
  const counted = mine.filter((a) => a.status === "approved");
  const perKind = SUMMARY_KINDS.map((k) => ({ kind: k, days: counted.filter((a) => a.kind === k).reduce((s, a) => s + weekdaysInYear(a, year, dailyHours), 0) }));
  return (
    <div className="mt-10 grid gap-8">
      {toDecide && toDecide.length > 0 && (
        <Section title="Ledighet att besluta om" count={toDecide.length}>
          {toDecide.map((a) => (
            <DecideRow key={a.id} item={a} />
          ))}
        </Section>
      )}
      <section aria-label={`Min frånvaro ${year}`}>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="col-span-2 rounded-xl border border-line bg-surface px-4 py-3 sm:col-span-1">
            <dt className="text-xs text-muted">Semester kvar</dt>
            <dd className={`mt-0.5 text-xl font-medium tabular-nums ${vacation && vacation.remaining <= 0 ? "text-alert" : ""}`}>
              {vacation ? String(Math.round(Math.max(vacation.remaining, 0) * 10) / 10).replace(".", ",") : "–"}
              {vacation && <span className="text-sm font-normal text-muted"> av {String(vacation.total).replace(".", ",")}</span>}
            </dd>
          </div>
          {perKind.map((p) => (
            <div key={p.kind} className="rounded-xl border border-line bg-surface px-4 py-3">
              <dt className="flex items-start gap-1.5 text-xs text-muted">
                <span className={`mt-[0.3em] size-2 shrink-0 rounded-full ${ABSENCE_DOT[p.kind]}`} aria-hidden />
                <span className="min-w-0 hyphens-manual">{ABSENCE_LABEL[p.kind]}</span>
              </dt>
              <dd className="mt-0.5 text-xl font-medium tabular-nums">{p.days ? days(p.days) : <span className="text-muted">–</span>}</dd>
            </div>
          ))}
        </dl>
        {mine.length > 0 && (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {mine.map((a) => (
              <MineRow key={a.id} item={a} todayISO={todayISO} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
        {title}
        {count ? <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium normal-case tracking-normal text-white">{count}</span> : null}
      </h2>
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{children}</ul>
    </section>
  );
}

function Kind({ item }: { item: Absence }) {
  return (
    <span className="w-32 shrink-0">
      <span className={`rounded px-1.5 py-px text-[11px] font-medium ${ABSENCE_STYLE[item.kind]}`}>{ABSENCE_LABEL[item.kind]}</span>
    </span>
  );
}

function MineRow({ item, todayISO }: { item: Absence; todayISO: string }) {
  const [gone, setGone] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (gone) return null;
  const past = item.end_date < todayISO;
  const canRemove = item.status === "pending" || (item.status === "approved" && !past);
  const remove = () =>
    startTransition(async () => {
      const res = await cancelAbsence(item.id);
      if (res.error) setError(res.error);
      else setGone(true);
    });
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${pending ? "opacity-60" : ""} ${past ? "text-muted" : ""}`}>
      <Kind item={item} />
      <span className="text-sm">{absenceRange(item)}</span>
      <span className="text-sm text-muted">{absenceAmount(item)}</span>
      <span className="flex-1" />
      {item.kind !== "sjuk" && (
        <span className={`rounded px-1.5 py-px text-[11px] font-medium ${STATUS_STYLE[item.status]}`}>{ABSENCE_STATUS_LABEL[item.status]}</span>
      )}
      {canRemove &&
        (confirm ? (
          <span className="flex items-center gap-2 text-sm">
            <span className="text-ink-2">{item.kind === "semester" ? "Ta bort? Dagarna kommer tillbaka." : "Ta bort?"}</span>
            <button type="button" onClick={remove} disabled={pending} className="rounded-md bg-alert px-2 py-0.5 font-medium text-white hover:opacity-90">
              Ta bort
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-md px-1.5 py-0.5 text-ink-2 hover:bg-subtle">
              Nej
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="text-sm text-muted hover:text-alert">
            Ta bort
          </button>
        ))}
      {error && <p role="alert" className="w-full text-xs text-alert">{error}</p>}
    </li>
  );
}

function DecideRow({ item }: { item: Absence }) {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const decide = (approve: boolean) =>
    startTransition(async () => {
      const res = await decideAbsence(item.id, approve);
      if (res.error) setError(res.error);
      else setDone(approve ? "Godkänd" : "Nekad");
    });

  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${pending ? "opacity-60" : ""}`}>
      <span className="w-36 shrink-0 truncate text-sm font-medium">{item.person ?? "Okänd"}</span>
      <Kind item={item} />
      <span className="text-sm">{absenceRange(item)}</span>
      <span className="text-sm text-muted">{absenceAmount(item)}</span>
      <span className="flex-1" />
      {done ? (
        <span className="text-sm text-muted">{done}</span>
      ) : (
        <span className="flex gap-1">
          <button
            type="button"
            onClick={() => decide(false)}
            disabled={pending}
            aria-label="Neka"
            title="Neka"
            className="rounded-md border border-line p-1 text-muted hover:bg-subtle hover:text-ink"
          >
            <X size={15} />
          </button>
          <button
            type="button"
            onClick={() => decide(true)}
            disabled={pending}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            <Check size={14} />
            Godkänn
          </button>
        </span>
      )}
      {item.note && <p className="w-full text-xs text-muted">{item.note}</p>}
      {error && <p role="alert" className="w-full text-xs text-alert">{error}</p>}
    </li>
  );
}
