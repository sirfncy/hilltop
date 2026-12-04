"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { MessageSquare, Plus, Trash2, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import { createTimeEntry, deleteTimeEntry, updateTimeEntry } from "@/lib/actions/planner";
import type { ProjectWithTasks, TimeEntry, TimeSuggestion } from "@/lib/data/time";
import { DaySummary } from "./DaySummary";

/** "1,5", "1.5", "1:30" eller "90m" → timmar. null om det inte går att tolka. */
function parseHours(text: string) {
  const t = text.trim().toLowerCase().replace(",", ".");
  if (!t) return null;
  const clock = t.match(/^(\d{1,2}):(\d{2})$/);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  const minutes = t.match(/^(\d+)\s*m(in)?$/);
  if (minutes) return Number(minutes[1]) / 60;
  const n = Number(t.replace(/\s*h$/, ""));
  return Number.isFinite(n) ? n : null;
}

const hoursText = (h: number) => String(h).replace(".", ",");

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
  summaryOn,
  suggestions,
  start,
  onClose,
}: {
  projects: ProjectWithTasks[];
  summaryOn: boolean;
  suggestions: TimeSuggestion[];
  start: PanelStart;
  onClose: () => void;
}) {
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
  const quarterOk = hours != null && hours > 0 && Number.isInteger(Math.round(hours * 4 * 1000) / 1000);
  const locked = Boolean(editing?.locked);
  const daySuggestions = editing ? [] : suggestions.filter((s) => s.date === date);
  const weekday = new Date(`${date}T12:00`).toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" });

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    // Är projektet redan valt (t.ex. från ett förslag) börjar du direkt på tiden
    (start.projectId || editing ? hoursInput.current : panel.current?.querySelector<HTMLSelectElement>("select"))?.focus();
    return () => document.removeEventListener("keydown", esc);
  }, [onClose, start.projectId, editing]);

  /** Väljer projekt + ärende med ett klick (från förslag eller Claude). */
  const pick = (p: string, t: string) => {
    if (p !== projectId) setSubprojectId("");
    setProjectId(p);
    setTaskId(t);
    setError(null);
    hoursInput.current?.focus();
  };

  const save = () => {
    if (!projectId) return setError("Välj ett projekt.");
    if (subprojects.length && !subprojectId) return setError("Välj vilket subprojekt tiden gäller.");
    if (hours == null) return setError("Skriv hur lång tid det tog, t.ex. 1,5 eller 1:30.");
    if (!quarterOk) return setError("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …");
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
    <>
      <div className="fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="time-entry-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[420px] flex-col border-l border-line bg-surface shadow-2xl"
      >
        <header className="flex items-center border-b border-line px-6 py-3">
          <div>
            <h2 id="time-entry-title" className="font-display text-lg font-medium">
              {editing ? "Ändra tid" : "Lägg till tid"}
            </h2>
            <p className="text-xs text-muted first-letter:uppercase">{weekday}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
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
            {locked && <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2">Tiden är fakturerad och låst. Prata med ekonomi om något behöver ändras.</p>}

            {daySuggestions.length > 0 && (
              <div>
                <span className="block text-xs text-ink-2">Du kommenterade de här ärendena – har du jobbat med dem?</span>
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

            {summaryOn && !editing && <DaySummary key={date} dateISO={date} onPick={(t) => pick(t.project_id, t.id)} pickedTaskId={taskId} />}

            <label className="block">
              <span className="block text-xs text-ink-2">Dag</span>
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
              <span className="block text-xs text-ink-2">Projekt</span>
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
                  Välj projekt…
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
                <legend className="text-xs text-ink-2">Subprojekt</legend>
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
                Ärende <span className="text-muted">(valfritt)</span>
              </span>
              <SearchSelect
                key={projectId}
                label="Ärende"
                value={taskId}
                onChange={setTaskId}
                disabled={!projectId || tasks.length === 0}
                placeholder={projectId ? (tasks.length ? "Sök ärende…" : "Projektet har inga ärenden") : "Välj projekt först"}
                emptyLabel="Inget särskilt ärende"
                options={tasks.map((t) => ({
                  value: t.id,
                  label: t.done ? `${t.title} (klar)` : t.title,
                  hint: t.key ?? undefined,
                }))}
              />
            </div>

            <label className="block">
              <span className="block text-xs text-ink-2">Tid</span>
              <span className="mt-1 flex items-center gap-2">
                <input
                  ref={hoursInput}
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  inputMode="decimal"
                  required
                  placeholder="t.ex. 1,5 eller 1:15"
                  className="w-40 rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
                />
                <span className={`text-sm ${hours != null && hours > 0 && !quarterOk ? "text-alert" : "text-muted"}`}>
                  {hours == null || hours <= 0
                    ? "timmar"
                    : quarterOk
                      ? `= ${Math.floor(hours)} h ${Math.round((hours % 1) * 60)} min`
                      : "Bara hela kvartar"}
                </span>
              </span>
            </label>

            {project?.billable && (
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-line px-3 py-2.5">
                <span>
                  <span className="block text-sm font-medium">Debiterbar</span>
                  <span className="block text-xs text-muted">{billable ? "Tiden faktureras kunden" : "Tiden faktureras inte"}</span>
                </span>
                <input type="checkbox" role="switch" checked={billable} onChange={(e) => setBillable(e.target.checked)} className="peer sr-only" />
                <span
                  aria-hidden
                  className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
                />
              </label>
            )}
            {project && !project.billable && <p className="text-xs text-muted">{project.name} är inte debiterbart – tiden faktureras inte.</p>}

            <label className="block">
              <span className="block text-xs text-ink-2">
                Kommentar <span className="text-muted">(valfritt)</span>
              </span>
              <textarea
                name="comment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={editing?.auto ? (editing.description ?? "Vad gjorde du?") : "Vad gjorde du?"}
                className="mt-1 w-full resize-none rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
              />
            </label>

            {error && (
              <p role="alert" className="text-sm text-alert">
                {error}
              </p>
            )}
          </fieldset>

          <div className="flex items-center gap-2 border-t border-line px-6 py-4">
            {editing && !locked && (
              confirmDelete ? (
                <span className="flex items-center gap-2 text-sm">
                  <span className="text-ink-2">Ta bort tiden?</span>
                  <button type="button" onClick={remove} disabled={pending} className="rounded-md bg-alert px-2.5 py-1 font-medium text-white hover:opacity-90 disabled:opacity-100 disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
                    Ta bort
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-md px-2 py-1 text-ink-2 hover:bg-subtle">
                    Nej
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-subtle hover:text-alert"
                >
                  <Trash2 size={15} />
                  Ta bort
                </button>
              )
            )}
            <span className="flex-1" />
            <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
              {locked ? "Stäng" : "Avbryt"}
            </button>
            {!locked && (
              <button
                type="submit"
                disabled={pending}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
              >
                {!editing && <Plus size={15} />}
                {pending ? "Sparar…" : editing ? "Spara ändringar" : "Spara tid"}
              </button>
            )}
          </div>
        </form>
      </aside>
    </>
  );
}
