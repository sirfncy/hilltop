"use client";

import { notifyTimeSaved } from "@/lib/timeSaved";
import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, CheckCircle2, Lock, MessageSquare, Plus, X } from "lucide-react";
import type { PendingTime as Pending, ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
import type { WorkType } from "@/lib/types";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, ABSENCE_STYLE, type Absence } from "@/lib/absence";
import { cancelAbsence } from "@/lib/actions/absence";
import type { PanelStart } from "./TimeEntryPanel";
import { TimeEntryPanel } from "@/components/LazyPanels";
import { fmtHours } from "@/lib/format";
import { approveTime, createTimeEntry, dismissTime } from "@/lib/actions/planner";
import { CustomerSelect } from "./CustomerSelect";
import { isQuarter, parseHours } from "@/components/HoursField";
import { useT } from "@/components/LocaleProvider";
import { read } from "@/lib/read";
import { safeAction } from "@/lib/safeAction";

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
  const router = useRouter();
  // Google är långsamt: veckan visas direkt, och nya kalendermöten kommer som förslag strax efter
  useEffect(() => {
    read("importMeetings").then(
      (news) => news && router.refresh(),
      () => {}, // utan nät kommer de nästa gång
    );
  }, [router]);
  const [panel, setPanel] = useState<PanelStart | null>(null);
  const close = useCallback(() => setPanel(null), []);
  const [selectedISO, setSelectedISO] = useState(() => days.find((d) => d.iso === todayISO)?.iso ?? days[0]?.iso);
  const [hiddenPending, setHiddenPending] = useState<Set<string>>(new Set());
  const [hiddenSuggestions, setHiddenSuggestions] = useState<Set<string>>(new Set());
  const d = days.find((x) => x.iso === selectedISO) ?? days[0];
  const daySuggestions = suggestions.filter((s) => s.date === d.iso && !hiddenSuggestions.has(`${s.date}:${s.task_id}`));
  const dayPending = pending.filter((p) => p.date === d.iso && !hiddenPending.has(p.id));
  const hidePending = useCallback((id: string) => setHiddenPending((h) => new Set(h).add(id)), []);
  const hideSuggestion = useCallback((date: string, taskId: string) => setHiddenSuggestions((h) => new Set(h).add(`${date}:${taskId}`)), []);
  const hasRegisteredAbove = Boolean(d.holiday) || d.eveHours > 0 || d.away.length > 0;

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
                  aria-label={`${tr("{day} {date}", { day: day.name, date: day.label })}${day.holiday ? `, ${tr(day.holiday)}` : ""}`}
                  title={day.holiday ? tr(day.holiday) : undefined}
                  // Röda dagar: röd text på både dag och datum
                  className={`flex w-full rounded-none flex-col items-center gap-2 px-1 py-4 text-center transition-colors sm:py-5 ${isSelected ? "bg-[color-mix(in_srgb,var(--color-primary)_16%,var(--color-surface))] shadow-[inset_0_-3px_0_var(--color-primary)]" : "hover:bg-subtle/70"}`}
                >
                  <span className={`text-xs sm:text-sm ${isSelected ? "font-semibold" : day.holiday ? "font-semibold" : "font-medium"} ${day.holiday ? "text-epic-red-fg" : isSelected ? "text-primary" : isToday ? "text-ink" : "text-ink-2"}`}>
                    {day.name.slice(0, 3)}
                  </span>
                  <span className={`text-[11px] sm:text-xs ${day.holiday ? "font-medium text-epic-red-fg" : isSelected ? "text-ink-2" : "text-muted"}`}>{day.label}</span>
                  <span className={`flex h-1.5 w-full max-w-16 overflow-hidden rounded-full ${isSelected ? "bg-surface" : "bg-subtle"}`} aria-hidden>
                    <span className="bar-grow h-full bg-primary" style={{ width: `${Math.min(100, (day.total / dailyHours) * 100)}%` }} />
                    <span className="bar-grow h-full bg-line-strong" style={{ width: `${Math.min(100, ((day.awayHours + day.eveHours) / dailyHours) * 100)}%` }} />
                  </span>
                  <span className={`mt-0.5 text-base tabular-nums sm:text-lg ${day.total ? "font-semibold text-ink" : "text-muted"}`}>{fmtHours(day.total)}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="border-t border-line px-4 py-5 sm:px-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-medium">
              {d.name} <span className="font-normal text-muted">{d.label}</span>
            </h2>
            <button
              type="button"
              onClick={() => setPanel({ date: d.iso })}
              className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary shadow-sm transition-colors hover:bg-primary-hover"
            >
              <Plus size={15} strokeWidth={2.25} aria-hidden />
              {tr("Lägg till tid")}
            </button>
          </div>

          {(dayPending.length > 0 || daySuggestions.length > 0) && (
            <div className="mb-3 rounded-lg border border-primary-200 bg-primary-soft/40 p-2.5">
              <h3 className="flex items-center gap-2 px-0.5 text-xs font-medium text-ink-2">
                {tr("Föreslagen tidsrapportering")}
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-on-primary">
                  {dayPending.length + daySuggestions.length}
                </span>
              </h3>
              <ul className="mt-2 space-y-1.5">
                {dayPending.map((p) => (
                  <SuggestionRow key={p.id} row={{ kind: "pending", item: p }} projects={projects} workTypeId={defaultWorkTypeId} onDone={() => hidePending(p.id)} />
                ))}
                {daySuggestions.map((s) => (
                  <SuggestionRow
                    key={`${s.date}:${s.task_id}`}
                    row={{ kind: "comment", item: s }}
                    projects={projects}
                    workTypeId={defaultWorkTypeId}
                    onDone={() => hideSuggestion(s.date, s.task_id)}
                  />
                ))}
              </ul>
            </div>
          )}

          <ul className="space-y-0.5">
            {d.holiday && (
              <li className="flex items-center gap-3 px-2.5 py-2.5 text-sm">
                <span className="rounded bg-epic-red-bg px-1.5 py-px text-[11px] font-medium text-epic-red-fg">{tr(d.holiday)}</span>
              </li>
            )}
            {d.eveHours > 0 && (
              <li className="flex items-center gap-3 px-2.5 py-2.5 text-sm">
                <span className="rounded bg-epic-red-bg px-1.5 py-px text-[11px] font-medium text-epic-red-fg">{tr("Ledig halvdag")}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{tr("Dagen före röd dag")}</span>
                <span className="w-14 shrink-0 text-right tabular-nums text-muted">{fmtHours(d.eveHours)}</span>
              </li>
            )}
            {d.away.map((a) => (
              <AwayRow key={a.id} item={a} todayISO={todayISO} dailyHours={dailyHours} />
            ))}
            {d.list.map((e, i) => (
              <li key={e.id} className={i > 0 || hasRegisteredAbove ? "border-t border-line" : ""}>
                <button
                  type="button"
                  onClick={() => setPanel({ date: e.date, entry: e })}
                  className="flex w-full items-center gap-3 rounded-md px-2.5 py-3 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink"
                  aria-label={tr("Ändra {hours} {title}", { hours: fmtHours(e.hours), title: e.task_title ?? e.project_name ?? e.description ?? "" })}
                >
                  {(e.task_key ?? e.project_code) && (
                    <span className="shrink-0 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">{e.task_key ?? e.project_code}</span>
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {e.auto ? e.description : (e.task_title ?? e.project_name)}
                    {!e.auto && e.description && <span className="text-muted"> · {e.description}</span>}
                  </span>
                  {e.work_type_name && <span className="shrink-0 rounded bg-subtle px-1.5 py-px text-[11px] text-muted">{tr(e.work_type_name)}</span>}
                  {e.locked && <Lock size={12} className="shrink-0 text-muted" aria-label={tr("Låst")} />}
                  <span className="w-16 shrink-0 text-right text-[15px] font-semibold tabular-nums text-ink">{fmtHours(e.hours)}</span>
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

/** En frånvarorad i dagens lista. Sjuk och VAB är alltid självgodkända och går att ta bort direkt härifrån. */
function AwayRow({ item, todayISO, dailyHours }: { item: Absence; todayISO: string; dailyHours: number }) {
  const tr = useT();
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (gone) return null;
  const past = item.end_date < todayISO;
  const selfApproved = item.kind === "sjuk" || item.kind === "vab";
  const canRemove = item.status === "pending" || (selfApproved && !past);
  const remove = () =>
    startTransition(async () => {
      const res = await safeAction(cancelAbsence(item.id));
      if (res.error) setError(res.error);
      else setGone(true);
    });
  return (
    <li className={`flex items-center gap-3 px-2.5 py-2.5 text-sm ${pending ? "opacity-60" : ""}`}>
      <span className={`rounded px-1.5 py-px text-[11px] font-medium ${ABSENCE_STYLE[item.kind]}`}>{tr(ABSENCE_LABEL[item.kind])}</span>
      <span className="min-w-0 flex-1 truncate text-ink-2">
        {item.status !== "approved" && <span className="text-muted">{tr(ABSENCE_STATUS_LABEL[item.status])}</span>}
      </span>
      <span className="shrink-0 tabular-nums text-muted">{fmtHours(Math.min(item.hours_per_day ?? dailyHours, dailyHours))}</span>
      {canRemove && (
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          aria-label={tr("Ta bort")}
          title={tr("Ta bort")}
          className="shrink-0 rounded-md p-1 text-muted hover:bg-subtle hover:text-alert disabled:cursor-not-allowed"
        >
          <X size={14} />
        </button>
      )}
      {error && <p role="alert" className="w-full text-xs text-alert">{error}</p>}
    </li>
  );
}

type SuggestionData = { kind: "pending"; item: Pending } | { kind: "comment"; item: TimeSuggestion };

/**
 * En rad i "Föreslagen tidsrapportering": klara ärenden, kalendermöten och ärenden du kommenterat
 * ser likadana ut (ikon, nyckel, ärendenamn, estimat, registrera tid och spara, kryss).
 */
function SuggestionRow({ row, projects, workTypeId, onDone }: { row: SuggestionData; projects: ProjectWithTasks[]; workTypeId: string | null; onDone: () => void }) {
  const tr = useT();
  const isPending = row.kind === "pending";
  const p = isPending ? row.item : null;
  const s = !isPending ? row.item : null;
  const meeting = isPending && p!.origin === "meeting";
  const Icon = isPending ? (meeting ? CalendarClock : CheckCircle2) : MessageSquare;

  const taskKey = isPending ? p!.task_key : s!.task_key;
  const title = isPending ? (p!.task_title ?? p!.description ?? tr("Tid")) : s!.task_title;
  const action = isPending ? null : tr("du kommenterade");
  const estimateHours = isPending ? p!.estimate_hours : null;
  const projectId = isPending ? p!.project_id : s!.project_id;
  const needsProject = isPending && !p!.project_id;
  // Bara nyckeln visas: ärendets (WEB-12) eller, utan ärende, kundens (WEB)
  const key = taskKey ?? (!needsProject ? (projects.find((pr) => pr.id === projectId)?.code ?? null) : null);
  const autoFocusHours = isPending && p!.needs_hours;

  const [hours, setHours] = useState(isPending ? toText(p!.hours) : "");
  const [chosenProjectId, setChosenProjectId] = useState(projectId ?? "");
  // Projekt med flera subprojekt: välj vilket tiden gäller (ett enda väljs automatiskt)
  const [subprojectId, setSubprojectId] = useState("");
  const effectiveProjectId = needsProject ? chosenProjectId : projectId;
  const subprojects = projects.find((pr) => pr.id === effectiveProjectId)?.subprojects ?? [];
  const chosenSub = subprojects.length === 1 ? subprojects[0].id : subprojects.some((sp) => sp.id === subprojectId) ? subprojectId : "";
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      if (needsProject && !chosenProjectId) return setError(tr("Välj en kund innan du godkänner."));
      // Samma tolkning som i tidspanelen: "1,5", "1:30", "90m" – och alltid hela kvartar
      const value = parseHours(hours);
      if (!value || value <= 0) return setError(tr("Fyll i hur många timmar."));
      if (!isQuarter(value)) return setError(tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …"));
      if (subprojects.length > 1 && !chosenSub) return setError(tr("Välj vilket projekt tiden gäller."));
      const res = isPending
        ? await safeAction(approveTime(p!.id, { hours: value, ...(needsProject && { projectId: chosenProjectId }), subprojectId: chosenSub || null, workTypeId }))
        : await safeAction(createTimeEntry({ date: s!.date, projectId: s!.project_id, taskId: s!.task_id, subprojectId: chosenSub || null, hours: value, comment: "", workTypeId }));
      if (res.error) return setError(res.error);
      notifyTimeSaved(isPending ? p!.date : s!.date);
      onDone();
    });

  const dismiss = () =>
    startTransition(async () => {
      if (isPending) {
        const res = await safeAction(dismissTime(p!.id));
        if (res.error) return setError(res.error);
      }
      onDone();
    });

  return (
    <li className={`rounded-lg border border-line bg-surface py-2 pl-4 pr-2.5 ${pending ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <Icon size={14} className="mr-1 shrink-0 text-muted" aria-hidden />
        {key && <span className="shrink-0 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">{key}</span>}
        <span className="min-w-[55%] flex-1 truncate text-sm sm:min-w-0">
          {title}
          {action && <span className="text-muted"> · {action}</span>}
        </span>
        {estimateHours != null && (
          <span className="shrink-0 text-xs text-muted" title={tr("Ursprungligt estimat på ärendet")}>
            {tr("Estimat {n} h", { n: toText(estimateHours) })}
          </span>
        )}
        {/* Kund och projekt i samma lista: klickar man på en kund med flera projekt vecklas de ut */}
        {(needsProject || subprojects.length > 1) && (
          <div className="w-40 shrink-0">
            <CustomerSelect
              projects={needsProject ? projects : projects.filter((pr) => pr.id === projectId)}
              projectId={effectiveProjectId ?? ""}
              subprojectId={chosenSub}
              onChange={(pid, sid) => {
                if (needsProject) setChosenProjectId(pid);
                setSubprojectId(sid);
                setError(null);
              }}
              size="sm"
            />
          </div>
        )}
        <label className="flex h-8 w-14 shrink-0 items-center gap-1 rounded-md border border-line px-2 focus-within:border-primary">
          <input
            value={hours}
            autoFocus={autoFocusHours}
            inputMode="decimal"
            onChange={(e) => setHours(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !pending && save()}
            placeholder="0"
            aria-label={tr("Timmar")}
            className="w-full min-w-0 bg-transparent text-right text-sm tabular-nums outline-none! focus-visible:shadow-none!"
          />
          <span className="text-xs text-muted">h</span>
        </label>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-8 shrink-0 rounded-md bg-primary px-2.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {tr("Spara")}
        </button>
        <button
          type="button"
          aria-label={tr("Ta bort förslaget")}
          title={tr("Ta bort förslaget")}
          onClick={dismiss}
          disabled={pending}
          className="shrink-0 rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
        >
          <X size={14} />
        </button>
      </div>
      {error && <p role="alert" className="mt-1.5 text-xs text-alert">{error}</p>}
    </li>
  );
}
