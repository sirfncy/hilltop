"use client";

import { useRef, useState, useTransition } from "react";
import { CalendarDays, Flag, Play } from "lucide-react";
import { closeSprint, startSprint } from "@/lib/actions/sprints";
import type { Sprint } from "@/lib/types";
import { t, type Locale } from "@/lib/i18n";
import type { Person } from "@/lib/types";
import { SprintPickModal } from "./SprintPickModal";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shortDate = (date: string) => new Date(date + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" });

/**
 * Sprint för valt projekt: visar pågående sprint och låter admin/projektledare
 * starta eller stänga den.
 */
export function SprintControl({
  projectId,
  sprint,
  plannedSprint,
  sprintCount,
  canManage,
  todayISO,
  people,
  locale,
}: {
  projectId: string;
  sprint: Sprint | null;
  /** Förberedd sprint som väntar på att startas */
  plannedSprint: Sprint | null;
  sprintCount: number;
  canManage: boolean;
  todayISO: string;
  people: Person[];
  locale: Locale;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  // Förslag: två veckor (sista dagen = om 13 dagar)
  const [endsOn, setEndsOn] = useState(plannedSprint?.ends_on ?? iso(new Date(Date.parse(todayISO) + 13 * 86_400_000)));
  const [pending, startTransition] = useTransition();
  const dateInput = useRef<HTMLInputElement>(null);

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });

  if (!sprint && !plannedSprint && !canManage) return <span className="text-sm text-muted">Ingen pågående sprint</span>;

  return (
    <div className="relative flex items-center gap-2">
      {sprint && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary">
          <Flag size={12} aria-hidden />
          {sprint.name}
          {sprint.ends_on && <span className="font-normal opacity-80">· slutar {shortDate(sprint.ends_on)}</span>}
        </span>
      )}
      {!sprint && plannedSprint && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-ink-2">
          <Flag size={12} aria-hidden />
          {plannedSprint.name}
          <span className="text-muted">· förberedd, inte startad</span>
        </span>
      )}
      {sprint?.ends_on && <DaysLeft endsOn={sprint.ends_on} todayISO={todayISO} />}
      {canManage && sprint && (
        <button
          aria-busy={pending}
          type="button"
          disabled={pending}
          onClick={() => run(() => closeSprint(sprint.id))}
          className="rounded-md border border-line bg-surface px-2.5 py-1 text-sm text-ink-2 hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? t(locale, "Stänger…") : t(locale, "Stäng sprint")}
        </button>
      )}
      {canManage && !sprint && (
        <>
          <button
            type="button"
            onClick={() => setPickOpen(true)}
            className="rounded-md border border-line bg-surface px-2.5 py-1 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
          >
            {t(locale, "Välj sprint")}
          </button>
          <span className="relative">
            <button
              type="button"
              onClick={() => dateInput.current?.showPicker()}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
            >
              <CalendarDays size={13} aria-hidden />
              {t(locale, "Slutdatum")}
              {endsOn && <span className="text-muted">· {shortDate(endsOn)}</span>}
            </button>
            <input
              ref={dateInput}
              type="date"
              value={endsOn}
              onChange={(e) => setEndsOn(e.target.value)}
              aria-label={t(locale, "Slutdatum")}
              tabIndex={-1}
              className="pointer-events-none absolute inset-0 opacity-0"
            />
          </span>
          <button
            aria-busy={pending}
            type="button"
            disabled={pending || !plannedSprint}
            title={plannedSprint ? undefined : t(locale, "Välj en sprint först")}
            onClick={() => plannedSprint && run(() => startSprint(projectId, plannedSprint.name, endsOn || null))}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            <Play size={13} aria-hidden />
            {pending ? t(locale, "Startar…") : t(locale, "Starta sprint")}
          </button>
        </>
      )}
      {error && <span role="alert" className="text-xs text-alert">{error}</span>}

      {pickOpen && (
        <SprintPickModal
          projectId={projectId}
          people={people}
          plannedSprint={plannedSprint}
          sprintCount={sprintCount}
          endsOn={endsOn || null}
          locale={locale}
          onClose={() => setPickOpen(false)}
        />
      )}
    </div>
  );
}

/** "5 dagar kvar" / "Sista dagen". Efter slutdatum visas bara datumet. */
function DaysLeft({ endsOn, todayISO }: { endsOn: string; todayISO: string }) {
  const days = Math.round((Date.parse(endsOn) - Date.parse(todayISO)) / 86_400_000);
  if (days < 0) return null;
  const text = days > 1 ? `${days} dagar kvar` : days === 1 ? "1 dag kvar" : "Sista dagen";
  return <span className={`text-xs ${days < 0 ? "font-medium text-alert" : days <= 2 ? "text-sun-900" : "text-muted"}`}>{text}</span>;
}
