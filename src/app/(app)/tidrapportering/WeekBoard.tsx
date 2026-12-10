"use client";

import { useCallback, useState, useTransition } from "react";
import { CalendarCheck, CalendarClock, CheckCircle2, Lock, MessageSquare, Plus, X } from "lucide-react";
import type { PendingTime as Pending, ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
import type { WorkType } from "@/lib/types";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, ABSENCE_STYLE, type Absence } from "@/lib/absence";
import { TimeEntryPanel, type PanelStart } from "./TimeEntryPanel";
import { fmtHours } from "@/lib/format";
import { approveTime, dismissTime } from "@/lib/actions/planner";
import { SearchSelect } from "@/components/SearchSelect";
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
  pending,
  workTypes,
  defaultWorkTypeId,
}: {
  days: WeekDay[];
  todayISO: string;
  dailyHours: number;
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
  /** Tid som väntar på godkännande (klara ärenden, kalendermöten) */
  pending: Pending[];
  workTypes: WorkType[];
  /** Förvald arbetstyp utifrån din arbetsroll */
  defaultWorkTypeId: string | null;
}) {
  const tr = useT();
  const [panel, setPanel] = useState<PanelStart | null>(null);
  const close = useCallback(() => setPanel(null), []);
  const [selectedISO, setSelectedISO] = useState(() => days.find((d) => d.iso === todayISO)?.iso ?? days[0]?.iso);
  const [hiddenPending, setHiddenPending] = useState<Set<string>>(new Set());
  const d = days.find((x) => x.iso === selectedISO) ?? days[0];
  const daySuggestions = suggestions.filter((s) => s.date === d.iso);
  const dayPending = pending.filter((p) => p.date === d.iso && !hiddenPending.has(p.id));
  const hidePending = useCallback((id: string) => setHiddenPending((h) => new Set(h).add(id)), []);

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
                  className={`flex w-full rounded-none flex-col items-center gap-1.5 px-1 py-3 text-center transition-colors sm:py-4 ${isSelected ? "bg-primary-soft" : "hover:bg-subtle/70"}`}
                >
                  <span className={`text-xs font-medium sm:text-sm ${isSelected ? "text-primary" : day.holiday ? "text-epic-red-fg" : isToday ? "text-ink" : "text-ink-2"}`}>
                    {day.name.slice(0, 3)}
                  </span>
                  <span className="text-[11px] text-muted sm:text-xs">{day.label}</span>
                  <span className="flex h-1.5 w-full max-w-10 overflow-hidden rounded-full bg-subtle" aria-hidden>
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

          {(dayPending.length > 0 || daySuggestions.length > 0) && (
            <div className="mb-3 rounded-lg border border-primary-200 bg-primary-soft/40 p-2.5">
              <h3 className="flex items-center gap-2 px-0.5 text-xs font-medium text-ink-2">
                {tr("Föreslagen tidsrapportering")}
                <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium text-on-primary">{dayPending.length + daySuggestions.length}</span>
              </h3>
              <ul className="mt-2 space-y-1.5">
                {dayPending.map((p) => (
                  <PendingRow key={p.id} item={p} projects={projects} onDone={() => hidePending(p.id)} />
                ))}
                {daySuggestions.map((s) => (
                  <li key={s.task_id}>
                    <button
                      type="button"
                      onClick={() => setPanel({ date: s.date, projectId: s.project_id, taskId: s.task_id })}
                      className="flex w-full items-center gap-2 rounded-md border border-dashed border-line-strong bg-surface px-2 py-1.5 text-left text-sm text-ink-2 hover:border-primary hover:text-ink"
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
              </ul>
            </div>
          )}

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
            {d.list.map((e, i) => (
              <li key={e.id} className={i > 0 ? "border-t border-line" : ""}>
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

const toText = (h: number) => (h ? String(h).replace(".", ",") : "");

/** En rad i "Föreslagen tidsrapportering": justera tiden och godkänn, direkt i dagen. */
function PendingRow({ item, projects, onDone }: { item: Pending; projects: ProjectWithTasks[]; onDone: () => void }) {
  const tr = useT();
  const [hours, setHours] = useState(toText(item.hours));
  const [projectId, setProjectId] = useState(item.project_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const meeting = item.origin === "meeting";
  // Projekt måste väljas om förslaget saknar ett (möten), annars är det redan satt
  const needsProject = !item.project_id;

  const approve = () =>
    startTransition(async () => {
      if (needsProject && !projectId) return setError(tr("Välj ett projekt innan du godkänner."));
      const value = Number(hours.replace(",", ".").replace(/h$/, "").trim());
      const res = await approveTime(item.id, { hours: value, ...(needsProject && { projectId }) });
      if (res.error) return setError(res.error);
      onDone();
    });

  return (
    <li className={`rounded-lg border border-line bg-surface px-2.5 py-2 ${pending ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        {meeting ? <CalendarClock size={14} className="shrink-0 text-muted" /> : <CheckCircle2 size={14} className="shrink-0 text-leaf-700" />}
        <span className="min-w-0 flex-1 truncate text-sm">
          {item.task_key && <span className="mr-1.5 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">{item.task_key}</span>}
          {item.task_title ?? item.description ?? tr("Tid")}
        </span>
        {item.estimate_hours != null && (
          <span className="shrink-0 text-xs text-muted" title={tr("Ursprungligt estimat på ärendet")}>
            {tr("Estimat {n} h", { n: toText(item.estimate_hours) })}
          </span>
        )}
        {needsProject && (
          <div className="w-44 shrink-0">
            <SearchSelect
              label={tr("Kund")}
              options={projects.map((p) => ({ value: p.id, label: p.name, hint: p.code ?? undefined }))}
              value={projectId}
              onChange={(v) => {
                setProjectId(v);
                setError(null);
              }}
              placeholder={tr("Välj projekt")}
            />
          </div>
        )}
        <label className="flex items-baseline gap-1 rounded-md border border-line px-2 py-1 focus-within:border-primary">
          <input
            value={hours}
            autoFocus={item.needs_hours}
            inputMode="decimal"
            onChange={(e) => setHours(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && approve()}
            placeholder="0"
            aria-label={tr("Timmar")}
            className="field-sizing-content min-w-[2ch] max-w-14 bg-transparent text-right text-sm tabular-nums outline-none"
          />
          <span className="text-xs text-muted">h</span>
        </label>
        <button
          type="button"
          onClick={approve}
          disabled={pending}
          className="rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {tr("Spara")}
        </button>
        <button
          type="button"
          aria-label={tr("Ta bort förslaget")}
          title={tr("Ta bort förslaget")}
          onClick={() =>
            startTransition(async () => {
              const res = await dismissTime(item.id);
              if (res.error) setError(res.error);
              else onDone();
            })
          }
          className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
        >
          <X size={14} />
        </button>
      </div>
      {item.needs_hours && !error && <p className="mt-1.5 text-xs text-muted">{tr("Ärendet saknade estimat – fyll i hur lång tid det tog.")}</p>}
      {error && <p role="alert" className="mt-1.5 text-xs text-alert">{error}</p>}
    </li>
  );
}
