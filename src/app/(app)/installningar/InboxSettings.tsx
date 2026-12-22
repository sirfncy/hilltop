"use client";

import { safeAction } from "@/lib/safeAction";
import { useState, useTransition } from "react";
import { saveInboxPrefs } from "@/lib/actions/inbox";
import { Notice } from "@/components/Notice";
import { t, type Locale } from "@/lib/i18n";

const SOURCES = [
  { key: "notifications", label: "Notiser", hint: "Ärenden, @-nämningar och beslut" },
  { key: "invites", label: "Mötesinbjudningar", hint: "Från Google Kalender" },
  { key: "birthdays", label: "Födelsedagar", hint: "Kollegor som fyller år" },
  { key: "away", label: "Ledigheter", hint: "Vem som är ledig de närmaste veckorna" },
  { key: "reminders", label: "Påminnelser", hint: "Till exempel att registrera tid" },
  { key: "mail", label: "Mejl", hint: "Olästa från Gmail" },
] as const;

/** Vad som ska visas i Inbox. Av/på per sort. */
export function InboxSettings({ off: initial, locale = "sv" }: { off: string[]; locale?: Locale }) {
  const [off, setOff] = useState(new Set(initial));
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const toggle = (key: string) => {
    const prev = off;
    const next = new Set(off);
    if (!next.delete(key)) next.add(key);
    setOff(next);
    startTransition(async () => {
      const res = await safeAction(saveInboxPrefs([...next]));
      if (res.error) {
        setError(res.error);
        setOff(prev);
      } else setError(null);
    });
  };

  return (
    <div>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {SOURCES.map((s) => {
          const on = !off.has(s.key);
          return (
            <li key={s.key} className="flex items-center gap-4 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{t(locale, s.label)}</span>
                <span className="block text-xs text-muted">{t(locale, s.hint)}</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={t(locale, s.label)}
                onClick={() => toggle(s.key)}
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-line-strong"}`}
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
