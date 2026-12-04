"use client";

import { useState, useTransition } from "react";
import { setProjectBillable } from "../actions";

/** Reglage: är tid på projektet debiterbar? Ej debiterbart = inget val vid tidrapportering. */
export function ProjectBillable({ projectId, billable }: { projectId: string; billable: boolean }) {
  const [on, setOn] = useState(billable);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-2" title={error ?? undefined}>
      <input
        type="checkbox"
        role="switch"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setOn(next);
          startTransition(async () => {
            const res = await setProjectBillable(projectId, next);
            if (res.error) {
              setOn(!next);
              setError(res.error);
            } else setError(null);
          });
        }}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
      />
      Debiterbart
      {error && <span className="text-xs text-alert">{error}</span>}
    </label>
  );
}
