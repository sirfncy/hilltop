"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { getDaySummary } from "@/lib/actions/daySummary";

/** Claudes kommentar om vad du suttit med den valda dagen. Bara som stöd – du fyller i tiden själv. */
export function DaySummary({ dateISO }: { dateISO: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const ask = () =>
    startTransition(async () => {
      const res = await getDaySummary(dateISO);
      setText(res.text ?? null);
      setError(res.error ?? null);
    });

  return (
    <div className="rounded-lg border border-primary-200 bg-primary-soft/40 px-3 py-2.5">
      <div className="flex items-center gap-2 text-sm">
        <Sparkles size={14} className="shrink-0 text-primary" aria-hidden />
        <span className="flex-1 font-medium">Claude om dagen</span>
        {!text && (
          <button type="button" onClick={ask} disabled={pending || !dateISO} className="text-sm text-primary hover:underline disabled:opacity-50">
            {pending ? "Tänker…" : error ? "Försök igen" : "Vad gjorde jag?"}
          </button>
        )}
      </div>
      {text && (
        <p aria-live="polite" className="mt-1.5 text-sm leading-relaxed text-ink-2">
          {text}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-alert">
          {error}
        </p>
      )}
      {!text && !error && <p className="mt-1 text-xs text-muted">En kort sammanfattning av ärenden, kommentarer och möten – du fyller i tiden själv.</p>}
    </div>
  );
}
