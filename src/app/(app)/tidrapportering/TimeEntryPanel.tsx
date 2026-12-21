"use client";

import { notifyTimeSaved } from "@/lib/timeSaved";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, MessageSquare, Plus, Trash2, X, Zap } from "lucide-react";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { parseQuickTime } from "@/lib/quickTime";
import { fmtHours } from "@/lib/format";
import { SearchSelect } from "@/components/SearchSelect";
import { CustomerSelect } from "./CustomerSelect";
import { HoursField, hoursText, isQuarter, parseHours } from "@/components/HoursField";
import { createTimeEntry, deleteTimeEntry, updateTimeEntry } from "@/lib/actions/planner";
import type { ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
import type { WorkType } from "@/lib/types";
import { Notice } from "@/components/Notice";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";

export type PanelStart = {
  date: string;
  /** Finns = ändra den här tidsposten */
  entry?: TimeEntry;
  /** Förvalt projekt/ärende, t.ex. från ett förslag */
  projectId?: string;
  taskId?: string;
  /** Redan tolkat från snabbfältet (QuickTimeField) */
  subprojectId?: string;
  hours?: number;
  comment?: string;
  workTypeId?: string;
};

/** Veckan i rutan: en rad per dag med det som redan är registrerat */
export type QuickWeekDay = { iso: string; hours: number };

/**
 * Lägg till eller ändra tid. Överst finns snabbfältet: skriv allt på en rad ("1,5h hmh design kontroll av filmer")
 * så fylls fälten under i medan du skriver. Enter sparar.
 *
 * Visas som sidopanel, eller – med `box` – som en ruta mitt på skärmen (skrivbordsappens kortkommando):
 * där syns snabbfältet och veckan först, och de vanliga fälten fälls ut med en knapp.
 */
export function TimeEntryPanel({
  projects,
  suggestions,
  workTypes,
  defaultWorkTypeId,
  start,
  onClose: onCloseProp,
  onSaved,
  box,
}: {
  /** Finns = visa som ruta mitt på skärmen med veckan, i stället för sidopanel */
  box?: { week: QuickWeekDay[]; todayISO: string };
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
  workTypes: WorkType[];
  /** Förvald arbetstyp utifrån din arbetsroll */
  defaultWorkTypeId: string | null;
  start: PanelStart;
  onClose: () => void;
  /** Anropas när tiden sparats (inte när panelen bara stängs) */
  onSaved?: () => void;
}) {
  const tr = useT();
  const locale = useLocale();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const editing = start.entry;
  const [date, setDate] = useState(start.date);
  const singleProject = projects.length === 1 ? projects[0] : null;
  const [projectId, setProjectId] = useState(editing?.project_id ?? start.projectId ?? singleProject?.id ?? "");
  const [taskId, setTaskId] = useState(editing?.task_id ?? start.taskId ?? "");
  const [subprojectId, setSubprojectId] = useState(
    editing?.subproject_id ?? start.subprojectId ?? (singleProject?.subprojects.length === 1 ? singleProject.subprojects[0].id : ""),
  );
  const [time, setTime] = useState(editing ? hoursText(editing.hours) : start.hours != null ? hoursText(start.hours) : "");
  // Kalenderns rubrik (t.ex. "Odd Hill / Bovän") står kvar som kommentar, så att tiden kan ändras utan att skriva något
  const [comment, setComment] = useState(editing?.description ?? start.comment ?? "");
  const [workTypeId, setWorkTypeId] = useState(editing?.work_type_id ?? start.workTypeId ?? defaultWorkTypeId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLElement>(null);
  const hoursInput = useRef<HTMLInputElement>(null);
  const quickInput = useRef<HTMLInputElement>(null);
  const [quick, setQuick] = useState("");
  // I rutan är de vanliga fälten hopfällda tills man ber om dem (eller något saknas när man sparar)
  const [expanded, setExpanded] = useState(!box);
  // Det som gällde när panelen öppnades: dit går fälten tillbaka när snabbfältet töms
  const [base] = useState({ projectId, taskId, subprojectId, time, comment, workTypeId });

  /** Snabbfältet fyller i fälten under medan man skriver. */
  const typeQuick = (text: string) => {
    setQuick(text);
    setError(null);
    if (!text.trim()) {
      setProjectId(base.projectId);
      setTaskId(base.taskId);
      setSubprojectId(base.subprojectId);
      setTime(base.time);
      setComment(base.comment);
      setWorkTypeId(base.workTypeId);
      return;
    }
    const q = parseQuickTime(text, projects, workTypes);
    const nextProject = q.projectId ?? base.projectId;
    const only = projects.find((p) => p.id === nextProject)?.subprojects;
    setProjectId(nextProject);
    setTaskId(q.taskId ?? (nextProject === base.projectId ? base.taskId : ""));
    setSubprojectId(q.subprojectId ?? (nextProject === base.projectId ? base.subprojectId : only?.length === 1 ? only[0].id : ""));
    setTime(q.hours != null ? hoursText(q.hours) : base.time);
    setComment(q.comment || base.comment);
    setWorkTypeId(q.workTypeId ?? base.workTypeId);
  };

  const project = projects.find((p) => p.id === projectId);
  // En sparad post kan gälla ett gammalt, klart ärende som inte längre finns i listan – visa det ändå
  const listed = project?.tasks ?? [];
  const tasks =
    editing?.task_id && editing.project_id === projectId && !listed.some((t) => t.id === editing.task_id)
      ? [...listed, { id: editing.task_id, key: editing.task_key, title: editing.task_title ?? "", done: true }]
      : listed;
  const subprojects = project?.subprojects ?? [];
  const hours = parseHours(time);
  const quarterOk = hours != null && hours > 0 && isQuarter(hours);
  const locked = Boolean(editing?.locked);
  const daySuggestions = editing ? [] : suggestions.filter((s) => s.date === date);
  const weekday = new Date(`${date}T12:00`).toLocaleDateString(dateLocale(locale), { weekday: "long", day: "numeric", month: "long" });

  useEffect(() => {
    // Ny tid: börja i snabbfältet. Ändrar du en post börjar du på tiden.
    if (!editing) quickInput.current?.focus();
    else if (projectId) hoursInput.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Väljer projekt + ärende med ett klick (från förslag). */
  const pick = (p: string, t: string) => {
    if (p !== projectId) setSubprojectId("");
    setProjectId(p);
    setTaskId(t);
    setError(null);
    hoursInput.current?.focus();
  };

  const save = () => {
    const fail = (message: string) => {
      setExpanded(true); // visa fälten, så att man ser vad som saknas
      setError(message);
    };
    if (!projectId) return fail(tr("Välj ett projekt."));
    if (subprojects.length && !subprojectId) return fail(tr("Välj vilket projekt tiden gäller."));
    if (hours == null) return fail(tr("Skriv hur lång tid det tog, t.ex. 1,5 eller 1:30."));
    if (!quarterOk) return fail(tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …"));
    if (!taskId && !comment.trim()) return fail(tr("Fyll i antingen ärende eller kommentar."));
    const input = { date, projectId, taskId: taskId || null, subprojectId: subprojectId || null, hours, comment, workTypeId: workTypeId || null };
    startTransition(async () => {
      const res = editing ? await updateTimeEntry(editing.id, input) : await createTimeEntry(input);
      if (res.error) return setError(res.error);
      notifyTimeSaved(date);
      onSaved?.();
      onClose();
    });
  };

  const remove = () =>
    startTransition(async () => {
      if (!editing) return;
      const res = await deleteTimeEntry(editing.id);
      if (res.error) return setError(res.error);
      onClose();
    });

  const workType = workTypes.find((w) => w.id === workTypeId);
  const task = tasks.find((t) => t.id === taskId);
  const chip = (label: string, value: string | null | undefined) => (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs ${value ? "border-primary-200 bg-primary-soft/50 text-ink" : "border-dashed border-line-strong text-muted"}`}>
      <span className="text-muted">{label}</span>
      {value && <span className="max-w-48 truncate font-medium">{value}</span>}
    </span>
  );
  const weekTotal = box?.week.reduce((sum, d) => sum + d.hours, 0) ?? 0;

  const content = (
    <>
    <header className="flex items-center border-b border-line px-6 py-3">
      <div>
        <h2 id="time-entry-title" className="font-display text-lg font-medium">
          {editing ? tr("Ändra tid") : tr("Lägg till tid")}
        </h2>
        <p className="text-xs text-muted first-letter:uppercase">{weekday}</p>
      </div>
      <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
        <X size={18} />
      </button>
    </header>

    <form
      className="flex flex-1 flex-col overflow-y-auto"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <fieldset disabled={locked} className="flex-1 space-y-5 px-6 py-5">
        {locked && <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2">{tr("Tiden ligger på en godkänd faktura och är låst. Prata med kundens projektledare om något behöver ändras.")}</p>}

        {!editing && (
          <div>
            <label htmlFor="quick-time" className="flex items-baseline justify-between gap-3 text-xs text-ink-2">
              {tr("Skriv allt på en rad")}
              <span className="truncate text-muted">{tr("t.ex. 1,5h kund design vad du gjorde")}</span>
            </label>
            <span className="relative mt-1 block">
              <Zap size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary" aria-hidden />
              <input
                id="quick-time"
                ref={quickInput}
                value={quick}
                onChange={(e) => typeQuick(e.target.value)}
                autoComplete="off"
                className="h-[42px] w-full rounded-lg border border-line-strong bg-surface pl-9 pr-3 outline-none transition-colors focus:border-primary"
              />
            </span>
            {!expanded && quick.trim() && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-live="polite">
                {chip(tr("Tid"), hours != null ? fmtHours(hours) : null)}
                {chip(tr("Kund"), project?.name)}
                {subprojects.length > 1 && chip(tr("Projekt"), subprojects.find((sp) => sp.id === subprojectId)?.name)}
                {task && chip(tr("Ärende"), task.key ?? task.title)}
                {workType && chip(tr("Arbetstyp"), tr(workType.name))}
                {chip(tr("Kommentar"), comment.trim() || null)}
              </div>
            )}
            {expanded ? (
              <div className="mt-5 flex items-center gap-3 text-xs text-muted" role="separator">
                <span className="h-px flex-1 bg-line" />
                {tr("eller fyll i fälten")}
                <span className="h-px flex-1 bg-line" />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="mt-3 inline-flex h-[34px] items-center gap-1.5 rounded-md border border-line px-3 text-sm text-ink-2 transition-colors hover:bg-subtle hover:text-ink"
              >
                <ChevronDown size={15} aria-hidden />
                {tr("Fyll i fälten i stället")}
              </button>
            )}
          </div>
        )}

        {box && (
          <div className="rounded-lg border border-line bg-subtle/40 p-2">
            <ol className="grid grid-cols-7 gap-1">
              {box.week.map((d) => {
                const day = new Date(`${d.iso}T12:00`);
                const selected = d.iso === date;
                return (
                  <li key={d.iso}>
                    <button
                      type="button"
                      onClick={() => setDate(d.iso)}
                      aria-pressed={selected}
                      className={`flex w-full flex-col items-center gap-0.5 rounded-md px-1 py-1.5 transition-colors ${selected ? "bg-primary text-on-primary" : "hover:bg-subtle"}`}
                    >
                      <span className={`text-[11px] first-letter:uppercase ${selected ? "" : d.iso === box.todayISO ? "font-semibold text-primary" : "text-muted"}`}>
                        {day.toLocaleDateString(dateLocale(locale), { weekday: "short" }).replace(".", "")}
                      </span>
                      <span className={`text-sm tabular-nums ${selected ? "font-semibold" : d.hours ? "font-medium text-ink" : "text-muted"}`}>{d.hours ? fmtHours(d.hours).replace(" h", "") : "–"}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="mt-2 flex items-center justify-between border-t border-line px-1.5 pt-2 text-xs text-ink-2">
              <span>{tr("Totalt den här veckan")}</span>
              <span className="text-sm font-semibold tabular-nums text-ink">{fmtHours(weekTotal)}</span>
            </p>
          </div>
        )}

        {expanded && (
        <>

        {daySuggestions.length > 0 && (
          <div>
            <span className="block text-xs text-ink-2">{tr("Du kommenterade de här ärendena – har du jobbat med dem?")}</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {daySuggestions.map((s) => {
                const active = taskId === s.task_id;
                return (
                  <button
                    key={s.task_id}
                    type="button"
                    onClick={() => pick(s.project_id, s.task_id)}
                    aria-pressed={active}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm ${
                      active ? "border-primary bg-primary-soft text-ink" : "border-dashed border-line-strong text-ink-2 hover:border-primary hover:text-ink"
                    }`}
                  >
                    <MessageSquare size={13} className="shrink-0 text-muted" aria-hidden />
                    {s.task_key && <span className="shrink-0 font-medium">{s.task_key}</span>}
                    <span className="truncate">{s.task_title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!singleProject && (
          <div>
            <span className="block text-xs text-ink-2">{tr("Kund")}</span>
            <span className="mt-1 block">
              <CustomerSelect
                projects={projects}
                projectId={projectId}
                subprojectId={subprojectId}
                onChange={(p, s) => {
                  if (p !== projectId) setTaskId("");
                  setProjectId(p);
                  setSubprojectId(s);
                  setError(null);
                }}
              />
            </span>
          </div>
        )}

        {singleProject && subprojects.length > 1 && (
          <fieldset>
            <legend className="text-xs text-ink-2">{tr("Projekt")}</legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {subprojects.map((sp) => (
                <label
                  key={sp.id}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus ${
                    subprojectId === sp.id ? "border-primary bg-primary-soft text-primary" : "border-line text-ink-2 hover:bg-subtle"
                  }`}
                >
                  <input
                    type="radio"
                    name="subproject"
                    value={sp.id}
                    checked={subprojectId === sp.id}
                    onChange={() => setSubprojectId(sp.id)}
                    className="sr-only"
                  />
                  {sp.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <label className="block">
          <span className="block text-xs text-ink-2">{tr("Tid")}</span>
          <span className="mt-1 block">
            <HoursField value={time} onChange={setTime} inputRef={hoursInput} required requireQuarters />
          </span>
        </label>

        <div>
          <span className="block text-xs text-ink-2">
            {tr("Ärende")} <span className="text-muted">{tr("(krävs om kommentar saknas)")}</span>
          </span>
          <SearchSelect
            key={projectId}
            label={tr("Ärende")}
            value={taskId}
            onChange={(v) => {
              setTaskId(v);
              setError(null);
            }}
            disabled={!projectId || tasks.length === 0}
            placeholder={projectId ? (tasks.length ? tr("Sök ärende…") : tr("Projektet har inga ärenden")) : tr("Välj projekt först")}
            emptyLabel={tr("Inget särskilt ärende")}
            options={tasks.map((t) => ({
              value: t.id,
              label: t.done ? tr("{title} (klar)", { title: t.title }) : t.title,
              hint: t.key ?? undefined,
            }))}
          />
        </div>

        <label className="block">
          <span className="block text-xs text-ink-2">
            {tr("Kommentar")} <span className="text-muted">{tr("(krävs om ärende saknas)")}</span>
          </span>
          <textarea
            name="comment"
            rows={3}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              setError(null);
            }}
            placeholder={tr("Vad gjorde du?")}
            className="mt-1 w-full resize-none rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
          />
        </label>

        <label className="block">
          <span className="block text-xs text-ink-2">{tr("Arbetstyp")}</span>
          <select
            value={workTypeId}
            onChange={(e) => setWorkTypeId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary"
          >
            <option value="">{tr("Ingen särskild")}</option>
            {workTypes.map((w) => (
              <option key={w.id} value={w.id}>{tr(w.name)}</option>
            ))}
          </select>
        </label>

        </>
        )}

        {error && (
          <Notice tone="error">{error}</Notice>
        )}
      </fieldset>

      <div className="flex items-center gap-2 border-t border-line px-6 py-4">
        {editing && !locked && (
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-subtle hover:text-alert disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Trash2 size={15} />
            {tr("Ta bort")}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
          {locked ? tr("Stäng") : tr("Avbryt")}
        </button>
        {!locked && (
          <button
            aria-busy={pending}
            type="submit"
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {!editing && <Plus size={15} />}
            {pending ? tr("Sparar…") : editing ? tr("Spara ändringar") : tr("Spara tid")}
          </button>
        )}
      </div>
    </form>
    </>
  );

  if (box) return <BoxShell onClose={onClose}>{content}</BoxShell>;
  return (
    <Slideover onClose={onClose} closing={closing} labelledBy="time-entry-title" width={420} panelRef={panel}>
      {content}
    </Slideover>
  );
}

/** Rutan mitt på skärmen (i stället för sidopanelen): mörkläggning, Esc och fokus som stannar i rutan. */
function BoxShell({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose, "container");
  return createPortal(
    <>
      <div className="fade-in fixed inset-0 z-[60] bg-scrim/20" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="time-entry-title"
        className="dialog fixed left-1/2 top-[12vh] z-[61] flex max-h-[80vh] w-[calc(100vw-2rem)] max-w-[460px] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left shadow-float outline-none"
      >
        {children}
      </div>
    </>,
    document.body,
  );
}
