"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import { createTimeEntry } from "@/lib/actions/planner";
import type { ProjectWithTasks } from "@/lib/data/time";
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

/** Knapp + sidopanel för att lägga till tid för hand. */
export function NewTimeEntry({ projects, todayISO, summaryOn }: { projects: ProjectWithTasks[]; todayISO: string; summaryOn: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover"
      >
        <Plus size={16} />
        Ny tidspost
      </button>
      {open && <Panel projects={projects} todayISO={todayISO} summaryOn={summaryOn} onClose={() => setOpen(false)} />}
    </>
  );
}

function Panel({
  projects,
  todayISO,
  summaryOn,
  onClose,
}: {
  projects: ProjectWithTasks[];
  todayISO: string;
  summaryOn: boolean;
  onClose: () => void;
}) {
  const [date, setDate] = useState(todayISO);
  const [projectId, setProjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLElement>(null);
  const tasks = projects.find((p) => p.id === projectId)?.tasks ?? [];
  const hours = parseHours(time);
  const quarterOk = hours != null && hours > 0 && Number.isInteger(Math.round(hours * 4 * 1000) / 1000);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    panel.current?.querySelector<HTMLInputElement>("input[name=date]")?.focus();
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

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
          <h2 id="time-entry-title" className="font-display text-lg font-medium">
            Ny tidspost
          </h2>
          <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>

        <form
          className="flex flex-1 flex-col overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (hours == null) return setError("Skriv hur lång tid det tog, t.ex. 1,5 eller 1:30.");
            if (!quarterOk) return setError("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …");
            startTransition(async () => {
              const res = await createTimeEntry({
                date: String(f.get("date")),
                projectId,
                taskId: taskId || null,
                hours,
                comment: String(f.get("comment") ?? ""),
              });
              if (res.error) return setError(res.error);
              onClose();
            });
          }}
        >
          <div className="flex-1 space-y-5 px-6 py-5">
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

            {summaryOn && <DaySummary key={date} dateISO={date} />}

            <label className="block">
              <span className="block text-xs text-ink-2">Projekt</span>
              <select
                required
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setTaskId("");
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

            <label className="block">
              <span className="block text-xs text-ink-2">
                Kommentar <span className="text-muted">(valfritt)</span>
              </span>
              <textarea
                name="comment"
                rows={3}
                placeholder="Vad gjorde du?"
                className="mt-1 w-full resize-none rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
              />
            </label>

            {error && (
              <p role="alert" className="text-sm text-alert">
                {error}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
            <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
              Avbryt
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {pending ? "Sparar…" : "Spara tid"}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
