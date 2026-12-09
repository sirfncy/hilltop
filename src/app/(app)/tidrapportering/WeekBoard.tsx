"use client";

import { useCallback, useState } from "react";
import { CalendarCheck, Lock, MessageSquare, Plus } from "lucide-react";
import type { ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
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
}: {
  days: WeekDay[];
  todayISO: string;
  dailyHours: number;
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
}) {
  const tr = useT();
  const [panel, setPanel] = useState<PanelStart | null>(null);
  const close = useCallback(() => setPanel(null), []);

  return (
    <>
      <ol className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {days.map((d) => {
          const isToday = d.iso === todayISO;
          const daySuggestions = suggestions.filter((s) => s.date === d.iso);
          return (
            <li key={d.iso}>
              <button
                type="button"
                onClick={() => setPanel({ date: d.iso })}
                aria-label={tr("Lägg till tid {day} {date}", { day: d.name.toLowerCase(), date: d.label })}
                className="group flex w-full items-center gap-3 px-4 py-3.5 sm:gap-4 sm:px-5 text-left hover:bg-subtle/70"
              >
                <span className="w-28 shrink-0 sm:w-36">
                  <span className={`font-medium ${isToday ? "text-primary" : d.holiday ? "text-epic-red-fg" : ""}`}>{d.name}</span>{" "}
                  <span className="text-sm text-muted">{d.label}</span>
                </span>
                <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
                    <span className="h-full bg-primary" style={{ width: `${Math.min(100, (d.total / dailyHours) * 100)}%` }} />
                    <span className="h-full bg-line-strong" style={{ width: `${Math.min(100, ((d.awayHours + d.eveHours) / dailyHours) * 100)}%` }} />
                </span>
                <span className="inline-flex w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-sm text-primary opacity-0 transition-opacity group-hover:w-auto group-hover:opacity-100 group-focus-visible:w-auto group-focus-visible:opacity-100">
                  <Plus size={14} />
                  {tr("Lägg till")}
                </span>
                <span className={`w-20 shrink-0 text-right text-lg tabular-nums ${d.total ? "font-medium text-ink" : "text-muted"}`}>
                  {fmtHours(d.total)}
                </span>
              </button>

              {(d.holiday || d.eveHours > 0 || d.list.length > 0 || d.away.length > 0 || daySuggestions.length > 0) && (
                <ul className="-mt-1.5 space-y-0.5 pb-3 pl-3 pr-2 sm:pl-[11.25rem] sm:pr-3">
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
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink"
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
                        className="flex w-full items-center gap-2 rounded-md border border-dashed border-line-strong px-2 py-1 text-left text-sm text-ink-2 hover:border-primary hover:text-ink"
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
                  {d.list.length > 0 && (
                    <li>
                      <button
                        type="button"
                        onClick={() => setPanel({ date: d.iso })}
                        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-primary hover:bg-subtle"
                      >
                        <Plus size={14} />
                        {tr("Lägg till tid")}
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      {panel && (
        <TimeEntryPanel
          key={`${panel.entry?.id ?? "ny"}-${panel.date}-${panel.taskId ?? ""}`}
          projects={projects}
          suggestions={suggestions}
          start={panel}
          onClose={close}
        />
      )}
    </>
  );
}
