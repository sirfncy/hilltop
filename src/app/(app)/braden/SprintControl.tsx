"use client";

import { useState, useTransition } from "react";
import { Flag, Settings2 } from "lucide-react";
import { closeSprint } from "@/lib/actions/sprints";
import type { Sprint } from "@/lib/types";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import type { Person } from "@/lib/types";
import { SprintPickModal } from "./SprintPickModal";

const shortDate = (date: string, locale: Locale) => new Date(date + "T00:00").toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" });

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
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });

  if (!sprint && !plannedSprint && !canManage) return <span className="text-sm text-muted">{t(locale, "Ingen pågående sprint")}</span>;

  return (
    <div className="relative flex items-center gap-2">
      {sprint && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary">
          <Flag size={12} aria-hidden />
          {sprint.name}
          {sprint.ends_on && <span className="font-normal opacity-80">· {t(locale, "slutar {date}", { date: shortDate(sprint.ends_on, locale) })}</span>}
        </span>
      )}
      {!sprint && plannedSprint && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-ink-2">
          <Flag size={12} aria-hidden />
          {plannedSprint.name}
          <span className="text-muted">· {t(locale, "förberedd, inte startad")}</span>
        </span>
      )}
      {sprint?.ends_on && <DaysLeft endsOn={sprint.ends_on} todayISO={todayISO} locale={locale} />}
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
        <button
          type="button"
          onClick={() => setPickOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-on-primary hover:bg-primary-hover"
        >
          <Settings2 size={13} aria-hidden />
          {t(locale, "Konfigurera sprint")}
        </button>
      )}
      {error && <span role="alert" className="text-xs text-alert">{error}</span>}

      {pickOpen && (
        <SprintPickModal
          projectId={projectId}
          people={people}
          plannedSprint={plannedSprint}
          sprintCount={sprintCount}
          todayISO={todayISO}
          locale={locale}
          onClose={() => setPickOpen(false)}
        />
      )}
    </div>
  );
}

/** "5 dagar kvar" / "Sista dagen". Efter slutdatum visas bara datumet. */
function DaysLeft({ endsOn, todayISO, locale }: { endsOn: string; todayISO: string; locale: Locale }) {
  const days = Math.round((Date.parse(endsOn) - Date.parse(todayISO)) / 86_400_000);
  if (days < 0) return null;
  const text = days > 1 ? t(locale, "{n} dagar kvar", { n: days }) : days === 1 ? t(locale, "1 dag kvar") : t(locale, "Sista dagen");
  return <span className={`text-xs ${days < 0 ? "font-medium text-alert" : days <= 2 ? "text-sun-900" : "text-muted"}`}>{text}</span>;
}
