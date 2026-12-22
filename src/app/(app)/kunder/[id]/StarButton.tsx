"use client";

import { useT } from "@/components/LocaleProvider";
import { useState, useTransition } from "react";
import { Star } from "lucide-react";
import { setProjectStar } from "../actions";
import { clearStarOverride, setStarOverride } from "@/lib/starStore";
import { safeAction } from "@/lib/safeAction";

/** Stjärna efter projektnamnet: markerade projekt hamnar i sidomenyn under Projekt. */
export function StarButton({ projectId, name, starred: initial }: { projectId: string; name: string; starred: boolean }) {
  const tr = useT();
  const [starred, setStarred] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-pressed={starred}
        aria-label={starred ? tr("Ta bort stjärnmarkering") : tr("Stjärnmarkera projektet")}
        title={starred ? tr("Ta bort från sidomenyn") : tr("Visa i sidomenyn")}
        onClick={() => {
          const next = !starred;
          setStarred(next);
          setStarOverride(projectId, name, next); // sidomenyn uppdateras direkt
          startTransition(async () => {
            const res = await safeAction(setProjectStar(projectId, next));
            if (res.error) {
              setStarred(!next);
              clearStarOverride(projectId);
              setError(res.error);
            } else setError(null);
          });
        }}
        className="rounded-md p-1.5 text-muted transition-colors hover:bg-subtle hover:text-ink"
      >
        <Star size={20} className={starred ? "fill-primary text-primary" : ""} />
      </button>
      {error && <span role="alert" className="absolute left-0 top-full mt-1 whitespace-nowrap text-xs text-alert">{error}</span>}
    </span>
  );
}
