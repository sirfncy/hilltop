"use client";

import { useState, useTransition } from "react";
import { Plus, Sparkles } from "lucide-react";
import { getDaySummary } from "@/lib/actions/daySummary";
import type { SummaryTask } from "@/lib/daySummary";

/**
 * Claudes kommentar om vad du suttit med den valda dagen.
 * Ärendena Claude utgick från visas som knappar – ett klick väljer ärendet i formuläret.
 */
export function DaySummary({ dateISO, onPick, pickedTaskId }: { dateISO: string; onPick: (task: SummaryTask) => void; pickedTaskId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [tasks, setTasks] = useState<SummaryTask[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const ask = () =>
    startTransition(async () => {
      const res = await getDaySummary(dateISO);
      setText(res.text ?? null);
      setTasks(res.tasks ?? []);
      setError(res.error ?? null);
    });

  return (
    <div className="rounded-lg border border-primary-200 bg-primary-soft/40 px-3 py-2.5">
      <div className="flex items-center gap-2 text-sm">
        <Sparkles size={14} className="shrink-0 text-primary" aria-hidden />
        <span className="flex-1 font-medium">Claude om dagen</span>
        {!text && (
          <button type="button" onClick={ask} disabled={pending || !dateISO} className="text-sm text-primary hover:underline disabled:text-disabled-ink disabled:no-underline">
            {pending ? "Tänker…" : error ? "Försök igen" : "Vad gjorde jag?"}
          </button>
        )}
      </div>
      {text && (
        <p aria-live="polite" className="mt-1.5 text-sm leading-relaxed text-ink-2">
          {text}
        </p>
      )}
      {tasks.length > 0 && (
        <div className="mt-2.5">
          <span className="block text-xs text-muted">Klicka för att lägga till tid på ärendet</span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {tasks.map((t) => {
              const active = pickedTaskId === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onPick(t)}
                  aria-pressed={active}
                  className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                    active ? "border-primary bg-primary text-white" : "border-primary-200 bg-surface text-ink-2 hover:border-primary hover:text-ink"
                  }`}
                >
                  <Plus size={12} className="shrink-0" aria-hidden />
                  {t.key && <span className="shrink-0 font-medium">{t.key}</span>}
                  <span className="truncate">{t.title}</span>
                </button>
              );
            })}
          </div>
        </div>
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
