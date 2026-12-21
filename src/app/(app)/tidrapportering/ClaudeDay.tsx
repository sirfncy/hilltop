"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Loader2, Plus, RotateCw, Sparkles, X } from "lucide-react";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { createSuggestedTask, getDaySummary } from "@/lib/actions/daySummary";
import type { DaySummaryResult, SummaryNewTask } from "@/lib/daySummary";
import type { ProjectWithTasks, TimeSuggestion } from "@/lib/data/time";
import type { WorkType } from "@/lib/types";
import { clockInTz, shiftISODate } from "@/lib/timezone";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import type { PanelStart } from "./TimeEntryPanel";
import { TimeEntryPanel } from "@/components/LazyPanels";

type Saved = DaySummaryResult & { at: number };

/**
 * Claude-knappen på Tidrapportering. Ett klick sammanfattar dagen hittills och föreslår
 * ärenden att lägga tid på – befintliga, eller nya som skapas med ett klick.
 */
export function ClaudeDay({
  todayISO,
  projects,
  suggestions,
  workTypes,
  defaultWorkTypeId,
  locale,
}: {
  todayISO: string;
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
  workTypes: WorkType[];
  defaultWorkTypeId: string | null;
  locale: Locale;
}) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<PanelStart | null>(null);
  // Sparade svar per dag, så att det går snabbt att öppna igen
  const [saved, setSaved] = useState<Record<string, Saved>>({});
  const closeClaude = useCallback(() => setOpen(false), []);
  const closePanel = useCallback(() => setPanel(null), []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t(locale, "Sammanfatta dagen hittills och föreslå ärenden")}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Sparkles size={15} className="text-muted" aria-hidden />
        {t(locale, "Hjälp")}
      </button>

      {open && (
        <ClaudeDayPanel
          todayISO={todayISO}
          locale={locale}
          saved={saved}
          onSaved={(date, res) => setSaved((s) => ({ ...s, [date]: { ...res, at: Date.now() } }))}
          onClose={closeClaude}
          onPick={(start) => {
            setOpen(false);
            setPanel(start);
          }}
        />
      )}

      {panel && (
        <TimeEntryPanel
          key={`${panel.date}-${panel.taskId ?? ""}`}
          projects={projects}
          suggestions={suggestions}
          workTypes={workTypes}
          defaultWorkTypeId={defaultWorkTypeId}
          start={panel}
          onClose={closePanel}
        />
      )}
    </>
  );
}

function ClaudeDayPanel({
  todayISO,
  locale,
  saved,
  onSaved,
  onClose: onCloseProp,
  onPick,
}: {
  todayISO: string;
  locale: Locale;
  saved: Record<string, Saved>;
  onSaved: (date: string, res: DaySummaryResult) => void;
  onClose: () => void;
  onPick: (start: PanelStart) => void;
}) {
  const { close, closing } = useSlideoverClose(onCloseProp);
  const tz = useTimeZone();
  const tr = (text: string) => t(locale, text);
  const [date, setDate] = useState(todayISO);
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const result = saved[date];
  const isToday = date === todayISO;

  const ask = useCallback(
    (day: string) =>
      startTransition(async () => {
        onSaved(day, await getDaySummary(day));
      }),
    [onSaved],
  );

  // Frågar Claude när en dag visas första gången
  useEffect(() => {
    if (!saved[date]) ask(date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const create = (n: SummaryNewTask) => {
    const id = `${n.project_id}:${n.title}`;
    setCreating(id);
    setCreateError(null);
    startTransition(async () => {
      const res = await createSuggestedTask(n.project_id, n.title);
      setCreating(null);
      if (res.error || !res.taskId) return setCreateError(tr(res.error ?? "Ärendet kunde inte skapas."));
      onPick({ date, projectId: n.project_id, taskId: res.taskId });
    });
  };

  const dayLabel = new Date(`${date}T12:00`).toLocaleDateString(dateLocale(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const navBtn = "rounded-md p-1 text-muted hover:bg-subtle hover:text-ink disabled:pointer-events-none disabled:opacity-40";
  const loading = pending && !creating;

  return (
    <Slideover onClose={close} closing={closing} labelledBy="claude-day-title" width={420}>
      <header className="flex items-center gap-2 border-b border-line px-6 py-3">
        <Sparkles size={18} className="shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="claude-day-title" className="font-display text-lg font-medium">
            {tr(isToday ? "Din dag hittills" : "Din dag")}
          </h2>
          <p className="text-xs text-muted first-letter:uppercase">{dayLabel}</p>
        </div>
        <button type="button" onClick={() => setDate(shiftISODate(date, -1))} aria-label={tr("Dagen före")} title={tr("Dagen före")} className={navBtn}>
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          onClick={() => setDate(shiftISODate(date, 1))}
          disabled={isToday}
          aria-label={tr("Dagen efter")}
          title={tr("Dagen efter")}
          className={navBtn}
        >
          <ChevronRight size={18} />
        </button>
        <button type="button" onClick={close} aria-label={tr("Stäng")} className="ml-1 rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </header>

      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5" aria-busy={loading}>
        {loading && !result ? (
          <p className="flex items-center gap-2 text-sm text-muted" role="status">
            <Loader2 size={15} className="animate-spin text-primary" aria-hidden />
            {tr("Claude går igenom dagen…")}
          </p>
        ) : result?.error ? (
          <p role="alert" className="text-sm text-alert">
            {tr(result.error)}
          </p>
        ) : result?.text ? (
          <>
            <p aria-live="polite" className={`text-sm leading-relaxed text-ink-2 transition-opacity ${loading ? "opacity-50" : ""}`}>
              {result.text}
            </p>

            {(result.tasks?.length ?? 0) > 0 && (
              <section>
                <h3 className="text-xs text-muted">{tr("Lägg till tid på")}</h3>
                <ul className="mt-2 space-y-1">
                  {result.tasks!.map((task) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick={() => onPick({ date, projectId: task.project_id, taskId: task.id })}
                        className="group flex w-full items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-left text-sm text-ink-2 hover:border-primary hover:text-ink"
                      >
                        {task.key && <span data-task-peek={task.key} className="shrink-0 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">{task.key}</span>}
                        <span className="min-w-0 flex-1 truncate">{task.title}</span>
                        <Plus size={14} className="shrink-0 text-primary" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {(result.newTasks?.length ?? 0) > 0 && (
              <section>
                <h3 className="text-xs text-muted">{tr("Saknas ett ärende? Claude föreslår")}</h3>
                <ul className="mt-2 space-y-1">
                  {result.newTasks!.map((n) => {
                    const id = `${n.project_id}:${n.title}`;
                    return (
                      <li key={id} className="flex items-center gap-2 rounded-md border border-dashed border-line-strong px-2.5 py-1.5 text-sm">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-ink">{n.title}</span>
                          <span className="block truncate text-xs text-muted">{n.project_label}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => create(n)}
                          disabled={pending}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-sm text-primary hover:bg-subtle disabled:text-disabled-ink"
                        >
                          {creating === id ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Plus size={14} aria-hidden />}
                          {tr("Skapa")}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {createError && (
                  <p role="alert" className="mt-1.5 text-xs text-alert">
                    {createError}
                  </p>
                )}
              </section>
            )}
          </>
        ) : null}
      </div>

      <footer className="flex items-center gap-2 border-t border-line px-6 py-3 text-xs text-muted">
        <span className="flex-1">
          {result && !result.error ? `${tr("Uppdaterad")} ${clockInTz(result.at, tz)} · ${tr("Du fyller i tiden själv")}` : tr("Du fyller i tiden själv")}
        </span>
        <button
          type="button"
          onClick={() => ask(date)}
          disabled={pending}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-primary hover:bg-subtle disabled:text-disabled-ink"
        >
          <RotateCw size={13} className={loading ? "animate-spin" : ""} aria-hidden />
          {tr("Uppdatera")}
        </button>
      </footer>
    </Slideover>
  );
}
