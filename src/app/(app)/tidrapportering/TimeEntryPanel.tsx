"use client";

import { notifyTimeSaved } from "@/lib/timeSaved";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useEffect, useRef, useState, useTransition } from "react";
import { MessageSquare, Plus, Trash2, X } from "lucide-react";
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
};

/** Sidopanel för att lägga till eller ändra tid. */
export function TimeEntryPanel({
  projects,
  suggestions,
  workTypes,
  defaultWorkTypeId,
  start,
  onClose: onCloseProp,
  onSaved,
}: {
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
  const [date] = useState(start.date);
  const singleProject = projects.length === 1 ? projects[0] : null;
  const [projectId, setProjectId] = useState(editing?.project_id ?? start.projectId ?? singleProject?.id ?? "");
  const [taskId, setTaskId] = useState(editing?.task_id ?? start.taskId ?? "");
  const [subprojectId, setSubprojectId] = useState(
    editing?.subproject_id ?? (singleProject?.subprojects.length === 1 ? singleProject.subprojects[0].id : ""),
  );
  const [time, setTime] = useState(editing ? hoursText(editing.hours) : "");
  // Kalenderns rubrik (t.ex. "Odd Hill / Bovän") står kvar som kommentar, så att tiden kan ändras utan att skriva något
  const [comment, setComment] = useState(editing?.description ?? "");
  const [workTypeId, setWorkTypeId] = useState(editing?.work_type_id ?? defaultWorkTypeId ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLElement>(null);
  const hoursInput = useRef<HTMLInputElement>(null);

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
    // Är kunden redan vald (enda projektet, eller från ett förslag) börjar du direkt på tiden
    if (projectId) hoursInput.current?.focus();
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
    if (!projectId) return setError(tr("Välj ett projekt."));
    if (subprojects.length && !subprojectId) return setError(tr("Välj vilket projekt tiden gäller."));
    if (hours == null) return setError(tr("Skriv hur lång tid det tog, t.ex. 1,5 eller 1:30."));
    if (!quarterOk) return setError(tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …"));
    if (!taskId && !comment.trim()) return setError(tr("Fyll i antingen ärende eller kommentar."));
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
        {locked && <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2">{tr("Tiden ligger på en godkänd faktura och är låst. Prata med kundens projektledare om något behöver ändras.")}</p>}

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
