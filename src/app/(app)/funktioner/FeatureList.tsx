"use client";

import { useState, useTransition } from "react";
import { saveClaudeFeature } from "@/lib/actions/settings";
import type { ClaudeFeature } from "@/lib/claudeFeatures";
import { useT } from "@/components/LocaleProvider";

type Feature = { key: ClaudeFeature; name: string; description: string; on: boolean };

/** Claude-funktionerna med ett reglage var. Ändringen sparas direkt och gäller hela teamet. */
export function FeatureList({ features }: { features: Feature[] }) {
  const tr = useT();
  const [on, setOn] = useState(() => Object.fromEntries(features.map((f) => [f.key, f.on])) as Record<ClaudeFeature, boolean>);
  const [error, setError] = useState<{ key: ClaudeFeature; text: string } | null>(null);
  const [, startTransition] = useTransition();

  const toggle = (key: ClaudeFeature) => {
    const next = !on[key];
    setOn((cur) => ({ ...cur, [key]: next }));
    setError(null);
    startTransition(async () => {
      const res = await saveClaudeFeature(key, next);
      if (res.error) {
        setOn((cur) => ({ ...cur, [key]: !next }));
        setError({ key, text: res.error });
      }
    });
  };

  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
      {features.map((f) => (
        <li key={f.key}>
          <label className="flex cursor-pointer items-start gap-4 px-5 py-4">
            <span className="min-w-0 flex-1">
              <span id={`feature-${f.key}`} className={`block text-sm font-medium ${on[f.key] ? "text-ink" : "text-muted"}`}>
                {tr(f.name)}
              </span>
              <span className="mt-0.5 block text-sm text-muted">{tr(f.description)}</span>
              {error?.key === f.key && (
                <span role="alert" className="mt-1 block text-xs text-alert">
                  {error.text}
                </span>
              )}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={on[f.key]}
              aria-labelledby={`feature-${f.key}`}
              onClick={() => toggle(f.key)}
              className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${on[f.key] ? "bg-primary" : "bg-line-strong"}`}
            >
              <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow transition-all ${on[f.key] ? "left-[18px]" : "left-0.5"}`} />
            </button>
          </label>
        </li>
      ))}
    </ul>
  );
}
