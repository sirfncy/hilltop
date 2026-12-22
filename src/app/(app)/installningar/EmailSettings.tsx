"use client";

import { safeAction } from "@/lib/safeAction";
import { useState, useTransition } from "react";
import { saveEmailPrefs } from "@/lib/actions/users";
import type { NotificationType } from "@/lib/actions/notifications";
import { Notice } from "@/components/Notice";
import { t as tr, type Locale } from "@/lib/i18n";

const TYPES: { key: NotificationType; label: string }[] = [
  { key: "assigned", label: "Tilldelad ett ärende" },
  { key: "comment", label: "Ny kommentar" },
  { key: "mention", label: "Nämnd med @" },
  { key: "task_updated", label: "Ärendet ändrat" },
  { key: "deadline", label: "Deadline idag" },
  { key: "time_approval", label: "Tid att godkänna" },
  { key: "absence_decided", label: "Beslut om ledighet" },
];

function Switch({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:bg-disabled ${on ? "bg-primary" : "bg-line-strong"}`}
    >
      <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

/** Mejl för notiser: ett huvudreglage och val per sort. Allt är på från början. */
export function EmailSettings({ enabled: initialEnabled, types: initialTypes, locale = "sv" }: { enabled: boolean; types: Record<string, boolean>; locale?: Locale }) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [types, setTypes] = useState(initialTypes);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const save = (nextEnabled: boolean, nextTypes: Record<string, boolean>) => {
    const prev = { enabled, types };
    setEnabled(nextEnabled);
    setTypes(nextTypes);
    startTransition(async () => {
      const res = await safeAction(saveEmailPrefs(nextEnabled, nextTypes));
      if (res.error) {
        setError(res.error);
        setEnabled(prev.enabled);
        setTypes(prev.types);
      } else setError(null);
    });
  };

  return (
    <div>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        <li className="flex items-center gap-4 px-5 py-3">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{tr(locale, "Få notiser som mejl")}</span>
            <span className="block text-xs text-muted">{tr(locale, "Skickas till din mejladress i Hilltop")}</span>
          </span>
          <Switch on={enabled} label={tr(locale, "Få notiser som mejl")} onClick={() => save(!enabled, types)} />
        </li>
        {TYPES.map((t) => (
          <li key={t.key} className="flex items-center gap-4 px-5 py-3">
            <span className={`min-w-0 flex-1 text-sm ${enabled ? "" : "text-muted"}`}>{tr(locale, t.label)}</span>
            <Switch
              on={enabled && (types[t.key] ?? true)}
              label={tr(locale, t.label)}
              disabled={!enabled}
              onClick={() => save(enabled, { ...types, [t.key]: !(types[t.key] ?? true) })}
            />
          </li>
        ))}
      </ul>
      {error && <Notice tone="error" className="mt-2">{error}</Notice>}
    </div>
  );
}
