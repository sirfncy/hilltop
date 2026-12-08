"use client";

import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useEffect, useRef, useState, useTransition } from "react";
import { MessageSquare, Plus, Trash2, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import { HoursField, hoursText, isQuarter, parseHours } from "@/components/HoursField";
import { createTimeEntry, deleteTimeEntry, updateTimeEntry } from "@/lib/actions/planner";
import type { ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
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
};

/** Sidopanel för att lägga till eller ändra tid. */
export function TimeEntryPanel({
  projects,
  suggestions,
  start,
  onClose: onCloseProp,
}: {
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
  start: PanelStart;
  onClose: () => void;
}) {
  const tr = useT();
  const locale = useLocale();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const editing = start.entry;
  const [date, setDate] = useState(start.date);
  const [projectId, setProjectId] = useState(editing?.project_id ?? start.projectId ?? "");
  const [taskId, setTaskId] = useState(editing?.task_id ?? start.taskId ?? "");
  const [subprojectId, setSubprojectId] = useState(editing?.subproject_id ?? "");
  const [time, setTime] = useState(editing ? hoursText(editing.hours) : "");
  const [comment, setComment] = useState(editing?.auto ? "" : (editing?.description ?? ""));
  const [billable, setBillable] = useState(editing?.billable ?? true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLElement>(null);
  const hoursInput = useRef<HTMLInputElement>(null);

  const project = projects.find((p) => p.id === projectId);
  const tasks = project?.tasks ?? [];
  const subprojects = project?.subprojects ?? [];
  const hours = parseHours(time);
  const quarterOk = hours != null && hours > 0 && isQuarter(hours);
  const locked = Boolean(editing?.locked);
  const daySuggestions = editing ? [] : suggestions.filter((s) => s.date === date);
  const weekday = new Date(`${date}T12:00`).toLocaleDateString(dateLocale(locale), { weekday: "long", day: "numeric", month: "long" });

  useEffect(() => {
    // Är projektet redan valt (t.ex. från ett förslag) börjar du direkt på tiden
    (start.projectId || editing ? hoursInput.current : panel.current?.querySelector<HTMLSelectElement>("select"))?.focus();
  }, [start.projectId, editing]);

  /** Väljer projekt + ärende med ett klick (från förslag). */
  const pick = (p: string, t: string) => {
    if (p !== projectId) setSubprojectId("");
    setProjectId(p);
    setTaskId(t);
    setError(null);
    hoursInput.current?.focus();
  };

  const save = () => {
    if (!projectId) return setError(tr("Välj ett projekt."));
    if (subprojects.length && !subprojectId) return setError(tr("Välj vilket subprojekt tiden gäller."));
    if (hours == null) return setError(tr("Skriv hur lång tid det tog, t.ex. 1,5 eller 1:30."));
    if (!quarterOk) return setError(tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …"));
    const input = { date, projectId, taskId: taskId || null, subprojectId: subprojectId || null, hours, comment, billable };
    startTransition(async () => {
      const res = editing ? await updateTimeEntry(editing.id, input) : await createTimeEntry(input);
      if (res.error) return setError(res.error);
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

  return (
    <Slideover onClose={onClose} closing={closing} labelledBy="time-entry-title" width={420} panelRef={panel}>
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
        {locked && <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2">{tr("Tiden är fakturerad och låst. Prata med ekonomi om något behöver ändras.")}</p>}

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

        <label className="block">
          <span className="block text-xs text-ink-2">{tr("Dag")}</span>
          <input
            name="date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="mt-1 w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
          />
        </label>

        <label className="block">
          <span className="block text-xs text-ink-2">{tr("Projekt")}</span>
          <select
            required
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setTaskId("");
              setSubprojectId("");
            }}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary"
          >
            <option value="" disabled>
              {tr("Välj projekt…")}
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.code} · ` : ""}
                {p.name}
              </option>
            ))}
          </select>
        </label>

        {subprojects.length > 0 && (
          <fieldset>
            <legend className="text-xs text-ink-2">{tr("Subprojekt")}</legend>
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

        <div>
          <span className="block text-xs text-ink-2">
            {tr("Ärende")} <span className="text-muted">{tr("(valfritt)")}</span>
          </span>
          <SearchSelect
            key={projectId}
            label={tr("Ärende")}
            value={taskId}
            onChange={setTaskId}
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
          <span className="block text-xs text-ink-2">{tr("Tid")}</span>
          <span className="mt-1 block">
            <HoursField value={time} onChange={setTime} inputRef={hoursInput} required requireQuarters />
          </span>
        </label>

        {project?.billable && (
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-line px-3 py-2.5">
            <span>
              <span className="block text-sm font-medium">{tr("Debiterbar")}</span>
              <span className="block text-xs text-muted">{billable ? tr("Tiden faktureras kunden") : tr("Tiden faktureras inte")}</span>
            </span>
            <input type="checkbox" role="switch" checked={billable} onChange={(e) => setBillable(e.target.checked)} className="peer sr-only" />
            <span
              aria-hidden
              className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
            />
          </label>
        )}
        {project && !project.billable && <p className="text-xs text-muted">{tr("{name} är inte debiterbart – tiden faktureras inte.", { name: project.name })}</p>}

        <label className="block">
          <span className="block text-xs text-ink-2">
            {tr("Kommentar")} <span className="text-muted">{tr("(valfritt)")}</span>
          </span>
          <textarea
            name="comment"
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={editing?.auto ? (editing.description ?? tr("Vad gjorde du?")) : tr("Vad gjorde du?")}
            className="mt-1 w-full resize-none rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
          />
        </label>

        {error && (
          <Notice tone="error">{error}</Notice>
        )}
      </fieldset>

      <div className="flex items-center gap-2 border-t border-line px-6 py-4">
        {editing && !locked && (
          confirmDelete ? (
            <span className="flex items-center gap-2 text-sm">
              <span className="text-ink-2">{tr("Ta bort tiden?")}</span>
              <button type="button" onClick={remove} disabled={pending} className="rounded-md bg-alert px-2.5 py-1 font-medium text-on-alert hover:opacity-90 disabled:opacity-100 disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
                {tr("Ta bort")}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-md px-2 py-1 text-ink-2 hover:bg-subtle">
                {tr("Nej")}
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-subtle hover:text-alert"
            >
              <Trash2 size={15} />
              {tr("Ta bort")}
            </button>
          )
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
    </Slideover>
  );
}
