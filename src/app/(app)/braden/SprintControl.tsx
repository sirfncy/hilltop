"use client";

import { useState, useTransition } from "react";
import { Settings2 } from "lucide-react";
import { closeSprint } from "@/lib/actions/sprints";
import type { Sprint } from "@/lib/types";
import { t, type Locale } from "@/lib/i18n";
import type { Person } from "@/lib/types";
import { SprintPickModal } from "./SprintPickModal";
import { SprintReportDialog } from "@/components/SprintReport";
import { safeAction } from "@/lib/safeAction";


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
  // Sprinten som nyss stängdes – dess rapport visas direkt
  const [reportId, setReportId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await safeAction(action());
      setError(res.error ?? null);
    });

  // Sprintens namn och slutdatum visas till vänster på brädet – här bara knapparna
  if (!canManage) return null;

  return (
    <div className="relative flex min-w-0 flex-wrap items-center gap-2">
      {canManage && sprint && (
        <button
          aria-busy={pending}
          type="button"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const res = await safeAction(closeSprint(sprint.id));
              if (!res.error) setReportId(sprint.id);
              return res;
            })
          }
          className="shrink-0 whitespace-nowrap rounded-md border border-line bg-surface px-2.5 py-1 text-sm text-ink-2 hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? t(locale, "Stänger…") : t(locale, "Stäng sprint")}
        </button>
      )}
      {canManage && !sprint && (
        <button
          type="button"
          onClick={() => setPickOpen(true)}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-on-primary hover:bg-primary-hover"
        >
          <Settings2 size={13} aria-hidden />
          {t(locale, "Konfigurera sprint")}
        </button>
      )}
      {error && <span role="alert" className="text-xs text-alert">{error}</span>}

      {reportId && <SprintReportDialog sprintId={reportId} onClose={() => setReportId(null)} />}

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
