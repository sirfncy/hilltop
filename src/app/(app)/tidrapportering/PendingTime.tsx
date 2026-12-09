"use client";

import { useState, useTransition } from "react";
import { CalendarClock, CheckCircle2, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import { approveTime, dismissTime } from "@/lib/actions/planner";
import type { PendingTime as Pending, ProjectWithTasks } from "@/lib/data/time";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale, type Locale } from "@/lib/i18n";

const day = (iso: string, locale: Locale) => new Date(iso + "T12:00").toLocaleDateString(dateLocale(locale), { weekday: "short", day: "numeric", month: "short" });
const toText = (h: number) => (h ? String(h).replace(".", ",") : "");

/**
 * Tid som Hilltop föreslår – när ett ärende blev klart, eller från kalendermöten.
 * Ändra tiden om det behövs och godkänn. Inget räknas förrän du godkänt.
 */
export function PendingTime({ items, projects }: { items: Pending[]; projects: ProjectWithTasks[] }) {
  const tr = useT();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = items.filter((i) => !hidden.has(i.id));
  if (shown.length === 0) return null;

  return (
    <section className="mb-8 rounded-xl border border-primary-200 bg-primary-soft/40 p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        {tr("Föreslagen tidsrapportering")} <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium text-on-primary">{shown.length}</span>
      </h2>
      <p className="mt-0.5 text-xs text-muted">{tr("Förslag från klara ärenden och möten. Justera tiden och godkänn – inget räknas innan dess.")}</p>
      <ul className="mt-3 space-y-2">
        {shown.map((item) => (
          <Row key={item.id} item={item} projects={projects} onDone={() => setHidden((h) => new Set(h).add(item.id))} />
        ))}
      </ul>
    </section>
  );
}

function Row({ item, projects, onDone }: { item: Pending; projects: ProjectWithTasks[]; onDone: () => void }) {
  const tr = useT();
  const locale = useLocale();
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
    <li className={`rounded-lg border border-line bg-surface px-3 py-2.5 ${pending ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {meeting ? <CalendarClock size={15} className="shrink-0 text-muted" /> : <CheckCircle2 size={15} className="shrink-0 text-leaf-700" />}
        <span className="w-24 shrink-0 text-xs text-muted">{day(item.date, locale)}</span>
        <span className="min-w-0 flex-1 truncate text-sm">
          {item.task_key && <span className="mr-1.5 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">{item.task_key}</span>}
          {item.task_title ?? item.description ?? tr("Tid")}
          {!meeting && <span className="text-muted"> · {tr("klart")}</span>}
        </span>
        {item.estimate_hours != null && (
          <span className="shrink-0 text-xs text-muted" title={tr("Ursprungligt estimat på ärendet")}>
            {tr("Estimat {n} h", { n: toText(item.estimate_hours) })}
          </span>
        )}
        {needsProject && (
          <div className="w-48 shrink-0">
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
          <X size={15} />
        </button>
      </div>
      {item.needs_hours && !error && <p className="mt-1.5 pl-[8.25rem] text-xs text-muted">{tr("Ärendet saknade estimat – fyll i hur lång tid det tog.")}</p>}
      {error && <p role="alert" className="mt-1.5 pl-[8.25rem] text-xs text-alert">{error}</p>}
    </li>
  );
}
