"use client";

import { useCallback, useState } from "react";
import { CalendarCheck, Lock, MessageSquare, Plus } from "lucide-react";
import type { ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
import type { WorkType } from "@/lib/types";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, ABSENCE_STYLE, type Absence } from "@/lib/absence";
import { TimeEntryPanel, type PanelStart } from "./TimeEntryPanel";
import { fmtHours } from "@/lib/format";
import { useT } from "@/components/LocaleProvider";

export type WeekDay = {
  name: string;
  label: string; // "4 dec."
  iso: string;
  weekend: boolean;
  /** Röd dag (t.ex. "Juldagen") – ingen tid behöver registreras */
  holiday: string | null;
  /** Automatiskt ifylld tid för röd dag (en hel arbetsdag på vardagar) */
  holidayHours: number;
  /** Automatiskt ifylld halvdag innan röd dag (0 om inställningen är av) */
  eveHours: number;
  list: TimeEntry[];
  away: Absence[];
  awayHours: number;
  total: number;
};


/** Veckans dagar. Klicka på en dag för att lägga till tid, på en tidspost för att ändra eller ta bort den. */
export function WeekBoard({
  days,
  todayISO,
  dailyHours,
  projects,
  suggestions,
  workTypes,
  defaultWorkTypeId,
}: {
  days: WeekDay[];
  todayISO: string;
  dailyHours: number;
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
  workTypes: WorkType[];
  /** Förvald arbetstyp utifrån din arbetsroll */
  defaultWorkTypeId: string | null;
}) {
  const tr = useT();
  const [panel, setPanel] = useState<PanelStart | null>(null);
  const close = useCallback(() => setPanel(null), []);
  const [selectedISO, setSelectedISO] = useState(() => days.find((d) => d.iso === todayISO)?.iso ?? days[0]?.iso);
  const d = days.find((x) => x.iso === selectedISO) ?? days[0];
  const daySuggestions = suggestions.filter((s) => s.date === d.iso);

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <ol className="grid grid-cols-7 divide-x divide-line">
          {days.map((day) => {
            const isToday = day.iso === todayISO;
            const isSelected = day.iso === d.iso;
            return (
              <li key={day.iso}>
                <button
                  type="button"
                  onClick={() => setSelectedISO(day.iso)}
                  aria-pressed={isSelected}
                  aria-label={tr("{day} {date}", { day: day.name, date: day.label })}
                  className={`flex w-full flex-col items-center gap-1.5 px-1 py-3 text-center transition-colors sm:py-4 ${isSelected ? "bg-primary-soft" : "hover:bg-subtle/70"}`}
                >
                  <span className={`text-xs font-medium sm:text-sm ${isSelected ? "text-primary" : day.holiday ? "text-epic-red-fg" : isToday ? "text-ink" : "text-ink-2"}`}>
                    {day.name.slice(0, 3)}
                  </span>
                  <span className="text-[11px] text-muted sm:text-xs">{day.label}</span>
                  <span className="flex h-1 w-full max-w-10 overflow-hidden rounded-full bg-subtle" aria-hidden>
                    <span className="h-full bg-primary" style={{ width: `${Math.min(100, (day.total / dailyHours) * 100)}%` }} />
                    <span className="h-full bg-line-strong" style={{ width: `${Math.min(100, ((day.awayHours + day.eveHours) / dailyHours) * 100)}%` }} />
                  </span>
                  <span className={`text-sm tabular-nums ${day.total ? "font-medium text-ink" : "text-muted"}`}>{fmtHours(day.total)}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="border-t border-line px-4 py-3 sm:px-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-medium">
              {d.name} <span className="font-normal text-muted">{d.label}</span>
            </h2>
            <button
              type="button"
              onClick={() => setPanel({ date: d.iso })}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-primary hover:bg-subtle"
            >
              <Plus size={14} />
              {tr("Lägg till tid")}
            </button>
          </div>

          <ul className="space-y-0.5">
            {d.holiday && (
              <li className="flex items-center gap-2 px-2 py-1 text-sm">
                <span className="rounded bg-epic-red-bg px-1.5 py-px text-[11px] font-medium text-epic-red-fg">{tr(d.holiday)}</span>
              </li>
            )}
            {d.eveHours > 0 && (
              <li className="flex items-center gap-2 px-2 py-1 text-sm">
                <span className="rounded bg-epic-red-bg px-1.5 py-px text-[11px] font-medium text-epic-red-fg">{tr("Ledig halvdag")}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{tr("Dagen före röd dag")}</span>
                <span className="w-14 shrink-0 text-right tabular-nums text-muted">{fmtHours(d.eveHours)}</span>
              </li>
            )}
            {d.away.map((a) => (
              <li key={a.id} className="flex items-center gap-2 px-2 py-1 text-sm">
                <span className={`rounded px-1.5 py-px text-[11px] font-medium ${ABSENCE_STYLE[a.kind]}`}>{tr(ABSENCE_LABEL[a.kind])}</span>
                <span className="min-w-0 flex-1 truncate text-ink-2">
                  {a.status !== "approved" && <span className="text-muted">{tr(ABSENCE_STATUS_LABEL[a.status])}</span>}
                </span>
                <span className="w-14 shrink-0 text-right tabular-nums text-muted">{fmtHours(Math.min(a.hours_per_day ?? dailyHours, dailyHours))}</span>
              </li>
            ))}
            {d.list.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => setPanel({ date: e.date, entry: e })}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink"
                  aria-label={tr("Ändra {hours} {title}", { hours: fmtHours(e.hours), title: e.task_title ?? e.project_name ?? e.description ?? "" })}
                >
                  {e.auto && <CalendarCheck size={13} className="shrink-0 text-muted" aria-label={tr("Från Veckoplan")} />}
                  {(e.task_key ?? e.project_code) && (
                    <span className="shrink-0 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">{e.task_key ?? e.project_code}</span>
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {e.auto ? e.description : (e.task_title ?? e.project_name)}
                    {!e.auto && e.description && <span className="text-muted"> · {e.description}</span>}
                  </span>
                  {e.work_type_name && <span className="shrink-0 rounded bg-subtle px-1.5 py-px text-[11px] text-muted">{tr(e.work_type_name)}</span>}
                  {!e.billable && e.project_id && (
                    <span className="shrink-0 text-[11px] text-muted" title={tr("Inte debiterbar")}>
                      {tr("Ej deb.")}
                    </span>
                  )}
                  {e.locked && <Lock size={12} className="shrink-0 text-muted" aria-label={tr("Låst")} />}
                  <span className="w-14 shrink-0 text-right tabular-nums text-muted">{fmtHours(e.hours)}</span>
                </button>
              </li>
            ))}
            {daySuggestions.map((s) => (
              <li key={s.task_id}>
                <button
                  type="button"
                  onClick={() => setPanel({ date: s.date, projectId: s.project_id, taskId: s.task_id })}
                  className="flex w-full items-center gap-2 rounded-md border border-dashed border-line-strong px-2 py-1.5 text-left text-sm text-ink-2 hover:border-primary hover:text-ink"
                >
                  <MessageSquare size={13} className="shrink-0 text-muted" aria-hidden />
                  {s.task_key && <span className="shrink-0 text-[11px] font-medium">{s.task_key}</span>}
                  <span className="min-w-0 flex-1 truncate">
                    {s.task_title} <span className="text-muted">· {tr("du kommenterade")}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-primary">
                    <Plus size={13} />
                    {tr("Lägg till tid")}
                  </span>
                </button>
              </li>
            ))}
            {!d.holiday && d.eveHours === 0 && d.away.length === 0 && d.list.length === 0 && daySuggestions.length === 0 && (
              <li className="px-2 py-3 text-sm text-muted">{tr("Ingen tid än")}</li>
            )}
          </ul>
        </div>
      </div>

      {panel && (
        <TimeEntryPanel
          key={`${panel.entry?.id ?? "ny"}-${panel.date}-${panel.taskId ?? ""}`}
          projects={projects}
          suggestions={suggestions}
          workTypes={workTypes}
          defaultWorkTypeId={defaultWorkTypeId}
          start={panel}
          onClose={close}
        />
      )}
    </>
  );
}
