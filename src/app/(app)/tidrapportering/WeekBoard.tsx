"use client";

import { useCallback, useState } from "react";
import { CalendarCheck, Lock, MessageSquare, Plus } from "lucide-react";
import type { ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, ABSENCE_STYLE, type Absence } from "@/lib/absence";
import { TimeEntryPanel, type PanelStart } from "./TimeEntryPanel";
import { fmtHours } from "@/lib/format";

export type WeekDay = {
  name: string;
  label: string; // "4 dec."
  iso: string;
  weekend: boolean;
  /** Röd dag (t.ex. "Juldagen") – ingen tid behöver registreras */
  holiday: string | null;
  /** Automatiskt ifylld tid för röd dag (en hel arbetsdag på vardagar) */
  holidayHours: number;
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
  summaryOn,
}: {
  days: WeekDay[];
  todayISO: string;
  dailyHours: number;
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
  summaryOn: boolean;
}) {
  const [panel, setPanel] = useState<PanelStart | null>(null);
  const close = useCallback(() => setPanel(null), []);

  return (
    <>
      <ol className="max-w-6xl divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {days.map((d) => {
          const isToday = d.iso === todayISO;
          const daySuggestions = suggestions.filter((s) => s.date === d.iso);
          return (
            <li key={d.iso}>
              <button
                type="button"
                onClick={() => setPanel({ date: d.iso })}
                aria-label={`Lägg till tid ${d.name.toLowerCase()} ${d.label}`}
                className="group flex w-full items-center gap-3 px-4 pb-2 pt-3.5 sm:gap-4 sm:px-5 text-left hover:bg-subtle/70"
              >
                <span className="w-28 shrink-0 sm:w-36">
                  <span className={`font-medium ${isToday ? "text-primary" : d.holiday ? "text-epic-red-fg" : ""}`}>{d.name}</span>{" "}
                  <span className="text-sm text-muted">{d.label}</span>
                </span>
                <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
                    <span className="h-full bg-epic-red-dot" style={{ width: `${Math.min(100, (d.holidayHours / dailyHours) * 100)}%` }} />
                    <span className="h-full bg-leaf-700" style={{ width: `${Math.min(100, (d.total / dailyHours) * 100)}%` }} />
                    <span className="h-full bg-line-strong" style={{ width: `${Math.min(100, (d.awayHours / dailyHours) * 100)}%` }} />
                </span>
                <span className="inline-flex w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-sm text-primary opacity-0 transition-opacity group-hover:w-auto group-hover:opacity-100 group-focus-visible:w-auto group-focus-visible:opacity-100">
                  <Plus size={14} />
                  Lägg till
                </span>
                <span className={`w-16 shrink-0 text-right tabular-nums ${d.total + d.holidayHours ? "font-medium text-ink" : "text-muted"}`}>
                  {fmtHours(d.total + d.holidayHours)}
                </span>
              </button>

              {(d.holiday || d.list.length > 0 || d.away.length > 0 || daySuggestions.length > 0) && (
                <ul className="space-y-0.5 px-3 pb-3 sm:px-5 sm:pl-[11.25rem]">
                  {d.holiday && (
                    <li className="flex items-center gap-2 px-2 py-1 text-sm">
                      <span className="rounded bg-epic-red-bg px-1.5 py-px text-[11px] font-medium text-epic-red-fg">Röd dag</span>
                      <span className="min-w-0 flex-1 truncate text-ink-2">
                        {d.holiday}
                        {d.holidayHours > 0 && <span className="text-muted"> · ifyllt automatiskt</span>}
                      </span>
                      <span className="w-14 shrink-0 text-right tabular-nums text-muted">{fmtHours(d.holidayHours)}</span>
                    </li>
                  )}
                  {d.away.map((a) => (
                    <li key={a.id} className="flex items-center gap-2 px-2 py-1 text-sm">
                      <span className={`rounded px-1.5 py-px text-[11px] font-medium ${ABSENCE_STYLE[a.kind]}`}>{ABSENCE_LABEL[a.kind]}</span>
                      <span className="min-w-0 flex-1 truncate text-ink-2">
                        {a.status !== "approved" && <span className="text-muted">{ABSENCE_STATUS_LABEL[a.status]}</span>}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted">{fmtHours(Math.min(a.hours_per_day ?? dailyHours, dailyHours))}</span>
                    </li>
                  ))}
                  {d.list.map((e) => (
                    <li key={e.id}>
                      <button
                        type="button"
                        onClick={() => setPanel({ date: e.date, entry: e })}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink"
                        aria-label={`Ändra ${fmtHours(e.hours)} ${e.task_title ?? e.project_name ?? e.description ?? ""}`}
                      >
                        {e.auto && <CalendarCheck size={13} className="shrink-0 text-muted" aria-label="Från Veckoplan" />}
                        {(e.task_key ?? e.project_code) && (
                          <span className="shrink-0 rounded bg-leaf-100 px-1.5 py-px text-[11px] font-medium text-leaf-900">{e.task_key ?? e.project_code}</span>
                        )}
                        <span className="min-w-0 flex-1 truncate">
                          {e.auto ? e.description : (e.task_title ?? e.project_name)}
                          {!e.auto && e.description && <span className="text-muted"> · {e.description}</span>}
                        </span>
                        {!e.billable && e.project_id && (
                          <span className="shrink-0 text-[11px] text-muted" title="Inte debiterbar">
                            Ej deb.
                          </span>
                        )}
                        {e.locked && <Lock size={12} className="shrink-0 text-muted" aria-label="Låst" />}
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
                          {s.task_title} <span className="text-muted">· du kommenterade</span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-primary">
                          <Plus size={13} />
                          Lägg till tid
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
                        Lägg till tid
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
          summaryOn={summaryOn}
          suggestions={suggestions}
          start={panel}
          onClose={close}
        />
      )}
    </>
  );
}
