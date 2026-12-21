"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { Plus, Zap } from "lucide-react";
import type { ProjectWithTasks } from "@/lib/data/time";
import type { WorkType } from "@/lib/types";
import { createTimeEntry } from "@/lib/actions/planner";
import { notifyTimeSaved } from "@/lib/timeSaved";
import { parseQuickTime, quickTimeComplete } from "@/lib/quickTime";
import { fmtHours } from "@/lib/format";
import { useT } from "@/components/LocaleProvider";
import type { PanelStart } from "./TimeEntryPanel";

/**
 * Skriv tid med vanliga ord: "1,5h hmh design kontroll av filmer". Det som känns igen visas direkt under
 * fältet. Enter sparar om allt finns med – annars öppnas panelen med det som redan tolkats ifyllt.
 */
export function QuickTimeField({
  date,
  projects,
  workTypes,
  defaultWorkTypeId,
  onOpenPanel,
  children,
}: {
  /** Det som står på samma rad som fältet: dagens rubrik före, knappen "Lägg till tid" efter */
  children: [React.ReactNode, React.ReactNode];
  date: string;
  projects: ProjectWithTasks[];
  workTypes: WorkType[];
  defaultWorkTypeId: string | null;
  onOpenPanel: (start: PanelStart) => void;
}) {
  const tr = useT();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const q = useMemo(() => parseQuickTime(text, projects, workTypes), [text, projects, workTypes]);
  const complete = quickTimeComplete(q, projects);
  const project = projects.find((p) => p.id === q.projectId);
  const task = project?.tasks.find((t) => t.id === q.taskId);
  const subproject = project?.subprojects.find((s) => s.id === q.subprojectId);
  const workType = workTypes.find((w) => w.id === q.workTypeId);

  const submit = () => {
    if (!text.trim() || pending) return;
    if (!complete) {
      onOpenPanel({
        date,
        projectId: q.projectId ?? undefined,
        taskId: q.taskId ?? undefined,
        subprojectId: q.subprojectId ?? undefined,
        hours: q.hours ?? undefined,
        comment: q.comment || undefined,
        workTypeId: q.workTypeId ?? undefined,
      });
      setText("");
      return;
    }
    startTransition(async () => {
      const res = await createTimeEntry({
        date,
        projectId: q.projectId!,
        taskId: q.taskId,
        subprojectId: q.subprojectId,
        hours: q.hours!,
        comment: q.comment,
        workTypeId: q.workTypeId ?? defaultWorkTypeId,
      });
      if (res.error) return setError(res.error);
      notifyTimeSaved(date);
      setText("");
      setError(null);
      input.current?.focus(); // redo för nästa rad
    });
  };

  const chip = (label: string, value: string | null | undefined) => (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs ${value ? "border-primary-200 bg-primary-soft/50 text-ink" : "border-dashed border-line-strong text-muted"}`}
    >
      <span className="text-muted">{label}</span>
      {value && <span className="max-w-48 truncate font-medium">{value}</span>}
    </span>
  );

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {children[0]}
      <label className="relative ml-auto block min-w-0 flex-1 basis-56 sm:max-w-md">
        <span className="sr-only">{tr("Skriv tid med vanliga ord")}</span>
        <Zap size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape") setText("");
          }}
          ref={input}
          readOnly={pending}
          aria-busy={pending}
          autoComplete="off"
          className="h-[34px] w-full rounded-md border border-line bg-surface pl-9 pr-9 text-sm outline-none transition-colors placeholder:text-muted read-only:opacity-60 focus:border-primary"
        />
        <button
          type="button"
          onClick={submit}
          disabled={!text.trim() || pending}
          aria-label={tr("Lägg till")}
          title={tr("Lägg till")}
          className="absolute right-1 top-1/2 grid size-[26px] -translate-y-1/2 place-items-center rounded text-muted transition-colors hover:bg-subtle hover:text-ink disabled:pointer-events-none disabled:opacity-40"
        >
          <Plus size={16} strokeWidth={2.25} aria-hidden />
        </button>
      </label>
      {children[1]}
      </div>
      {text.trim() && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-live="polite">
          {chip(tr("Tid"), q.hours != null ? fmtHours(q.hours) : null)}
          {chip(tr("Kund"), project?.name)}
          {project && project.subprojects.length > 1 && chip(tr("Projekt"), subproject?.name)}
          {task && chip(tr("Ärende"), task.key ?? task.title)}
          {workType && chip(tr("Arbetstyp"), tr(workType.name))}
          {chip(tr("Kommentar"), q.comment || null)}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-alert">
          {error}
        </p>
      )}
    </div>
  );
}
