"use client";

import { useState, useTransition } from "react";
import { saveNotifyPrefs } from "@/lib/actions/users";
import type { NotificationType } from "@/lib/actions/notifications";
import { Notice } from "@/components/Notice";
import { t as tr, type Locale } from "@/lib/i18n";

const TYPES: { key: NotificationType; label: string; hint: string }[] = [
  { key: "assigned", label: "Tilldelad ett ärende", hint: "När någon ger dig ett ärende" },
  { key: "mention", label: "Nämnd med @", hint: "I kommentarer och beskrivningar" },
  { key: "comment", label: "Ny kommentar", hint: "På ärenden du är tilldelad, skapat eller kommenterat" },
  { key: "deadline", label: "Deadline idag", hint: "På morgonen den dag ett av dina ärenden ska vara klart" },
  { key: "ai_task", label: "Ärenden från Claude", hint: "När Claude skapat ett ärende från mejl eller Slack" },
  { key: "time_approval", label: "Tid att godkänna", hint: "När det finns tidsförslag som väntar på dig" },
  { key: "absence_decided", label: "Beslut om ledighet", hint: "När din ansökan godkänns eller nekas" },
  { key: "absence_request", label: "Ansökningar om ledighet", hint: "Admin: när någon ansöker om ledighet eller anmäler sjukdom" },
  { key: "absence_cancelled", label: "Borttagen ledighet", hint: "Admin: när någon tar bort sin ledighet" },
];

/** Reglage per notistyp. Allt är på från början. */
export function NotifySettings({
  prefs: initial,
  locale = "sv",
  claudeConnected,
  isAdmin,
}: {
  prefs: Record<string, boolean>;
  locale?: Locale;
  claudeConnected: boolean;
  isAdmin: boolean;
}) {
  const [prefs, setPrefs] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const toggle = (key: NotificationType) => {
    const next = { ...prefs, [key]: !(prefs[key] ?? true) };
    setPrefs(next);
    startTransition(async () => {
      const res = await saveNotifyPrefs(next);
      if (res.error) {
        setError(res.error);
        setPrefs(prefs);
      } else setError(null);
    });
  };

  return (
    <div>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {TYPES.map((t) => {
          const missing =
            t.key === "ai_task" && !claudeConnected
              ? "Kräver koppling till Claude"
              : t.key.startsWith("absence_") && t.key !== "absence_decided" && !isAdmin
                ? "Bara för admin"
                : null;
          const disabled = missing !== null;
          const on = !disabled && (prefs[t.key] ?? true);
          return (
            <li key={t.key} className="flex items-center gap-4 px-5 py-3" title={missing ? tr(locale, missing) : undefined}>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm font-medium ${disabled ? "text-muted" : ""}`}>{tr(locale, t.label)}</span>
                <span className="block text-xs text-muted">{missing ? tr(locale, missing) : tr(locale, t.hint)}</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={tr(locale, t.label)}
                disabled={disabled}
                onClick={() => toggle(t.key)}
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:bg-disabled ${on ? "bg-primary" : "bg-line-strong"}`}
              >
                <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </li>
          );
        })}
      </ul>
      {error && <Notice tone="error" className="mt-2">{error}</Notice>}
    </div>
  );
}
