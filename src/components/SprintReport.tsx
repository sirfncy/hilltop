"use client";

import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { X } from "lucide-react";
import { getSprintReport, type SprintReport, type SprintReportTask } from "@/lib/actions/sprints";
import { formatHours } from "@/lib/format";
import { dateLocale } from "@/lib/i18n";
import { Avatar } from "./AssigneeMenu";
import { Skeleton } from "./Skeletons";
import { useLocale, useT } from "./LocaleProvider";

const sum = (list: SprintReportTask[], pick: (t: SprintReportTask) => number) => list.reduce((s, t) => s + pick(t), 0);

/** En kalenderdag (YYYY-MM-DD) som "3 dec", utan tidszon. */
const day = (iso: string, locale: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Sprintrapport i en ruta: vad som blev klart, vad som flyttades till nästa sprint och hur
 * estimaten stod sig mot den registrerade tiden. Visas när en sprint stängs och under Avslutade.
 */
export function SprintReportDialog({ sprintId, onClose }: { sprintId: string; onClose: () => void }) {
  const tr = useT();
  const locale = useLocale();
  const [report, setReport] = useState<SprintReport | null | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);

  useEffect(() => {
    let alive = true;
    getSprintReport(sprintId)
      .then((r) => alive && setReport(r))
      .catch(() => alive && setReport(null));
    return () => {
      alive = false;
    };
  }, [sprintId]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const done = report?.tasks.filter((t) => t.done) ?? [];
  const moved = report?.tasks.filter((t) => !t.done) ?? [];
  // Estimat mot registrerad tid jämförs bara för det som blev klart (och hade ett estimat)
  const estimated = done.filter((t) => t.estimate != null);
  const estimate = sum(estimated, (t) => t.estimate ?? 0);
  const spentOnEstimated = sum(estimated, (t) => t.spent);
  const diff = estimate > 0 ? Math.round(((spentOnEstimated - estimate) / estimate) * 100) : null;

  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-scrim/20" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sprint-report-title"
        className="fixed inset-0 z-50 flex flex-col bg-surface pt-[env(safe-area-inset-top)] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[90dvh] sm:w-[min(48rem,94vw)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border sm:border-line sm:pt-0 sm:shadow-lg"
      >
        <header className="flex items-start gap-3 border-b border-line px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 id="sprint-report-title" className="font-display text-lg font-medium">
              {report ? tr("Rapport: {name}", { name: report.name }) : tr("Sprintrapport")}
            </h2>
            {report && (
              <p className="text-xs text-muted">
                {day(report.starts_on, dateLocale(locale))}
                {report.closed_at && ` – ${day(report.closed_at.slice(0, 10), dateLocale(locale))}`}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
          {report === undefined ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full rounded-lg bg-subtle" />
              <Skeleton className="h-40 w-full rounded-lg bg-subtle" />
            </div>
          ) : report === null ? (
            <p className="text-sm text-muted">{tr("Rapporten kunde inte hämtas.")}</p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
                <Stat label={tr("Klart")} value={`${done.length} / ${report.tasks.length}`} />
                <Stat
                  label={report.next_sprint ? tr("Flyttat till {name}", { name: report.next_sprint }) : tr("Inte klart")}
                  value={report.complete ? String(moved.length) : "–"}
                />
                <Stat label={tr("Estimat (klart)")} value={estimate > 0 ? formatHours(estimate) : "–"} />
                <Stat
                  label={tr("Registrerat (klart)")}
                  value={estimate > 0 ? formatHours(spentOnEstimated) : "–"}
                  note={diff == null ? null : diff === 0 ? tr("som estimerat") : diff > 0 ? tr("{n} % över", { n: diff }) : tr("{n} % under", { n: -diff })}
                  alert={diff != null && diff > 10}
                />
              </dl>
              {!report.complete && (
                <p className="mt-3 text-xs text-muted">{tr("Sprinten stängdes innan rapporterna fanns, så bara det som blev klart visas.")}</p>
              )}

              <TaskGroup title={tr("Klart")} tasks={done} empty={tr("Inget blev klart i sprinten.")} />
              {report.complete && moved.length > 0 && (
                <TaskGroup title={report.next_sprint ? tr("Flyttat till {name}", { name: report.next_sprint }) : tr("Inte klart")} tasks={moved} />
              )}
              <p className="mt-6 text-xs text-muted">{tr("Registrerad tid är godkänd tid, inklusive deluppgifter. Den räknas om när rapporten öppnas.")}</p>
            </>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}

function Stat({ label, value, note, alert = false }: { label: string; value: string; note?: string | null; alert?: boolean }) {
  return (
    <div className="bg-surface px-4 py-3">
      <dt className="truncate text-xs text-muted" title={label}>
        {label}
      </dt>
      <dd className="mt-1 font-display text-xl font-medium tabular-nums">{value}</dd>
      {note && <dd className={`text-xs ${alert ? "text-alert" : "text-muted"}`}>{note}</dd>}
    </div>
  );
}

function TaskGroup({ title, tasks, empty }: { title: string; tasks: SprintReportTask[]; empty?: string }) {
  const tr = useT();
  return (
    <section className="mt-7" aria-label={title}>
      <h3 className="mb-2 flex items-baseline gap-2 font-medium">
        {title} <span className="font-normal text-muted">({tasks.length})</span>
        <span className="ml-auto hidden text-xs font-normal text-muted sm:inline">{tr("Registrerat / estimat")}</span>
      </h3>
      {tasks.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {tasks.map((t) => {
            const over = t.estimate != null && t.spent > t.estimate;
            return (
              <li key={t.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                {t.key && <span data-task-peek={t.key} className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{t.key}</span>}
                <span className="min-w-0 flex-1 truncate">{t.title}</span>
                <span title={t.assignee ?? tr("Ingen tilldelad")}>
                  <Avatar name={t.assignee} />
                </span>
                <span className={`w-24 shrink-0 text-right text-xs tabular-nums ${over ? "font-medium text-alert" : "text-muted"}`}>
                  {formatHours(t.spent)} / {t.estimate != null ? formatHours(t.estimate) : "–"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
