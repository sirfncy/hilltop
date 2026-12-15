"use client";

import { useRef, useState } from "react";
import { AssigneeMenu } from "./AssigneeMenu";
import type { Person } from "@/lib/types";
import { useT } from "./LocaleProvider";

export type QuickTask = { title: string; assignee_id: string | null; estimate_hours: number | null };

/**
 * Ett fält för att skapa ett ärende: skriv titeln, välj person och estimat på samma rad, Enter sparar.
 * Personen är du själv från början. Efter sparning töms titeln och fokus stannar kvar.
 */
export function QuickCreate({
  people,
  meId,
  onCreate,
  onCancel,
  placeholder,
  autoFocus = false,
  compact = false,
}: {
  people: Person[];
  meId: string | null;
  onCreate: (task: QuickTask) => Promise<string | void>;
  onCancel?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Smal variant (i en brädkolumn): person och estimat på en egen rad */
  compact?: boolean;
}) {
  const tr = useT();
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState<string | null>(meId);
  const [estimate, setEstimate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function submit() {
    const clean = title.trim();
    if (!clean) return onCancel?.();
    const hours = estimate.trim() === "" ? null : Number(estimate.replace(",", "."));
    if (hours !== null && (!Number.isFinite(hours) || hours < 0)) return setError(tr("Estimatet ska vara ett antal timmar."));
    setSaving(true);
    const err = await onCreate({ title: clean, assignee_id: assignee, estimate_hours: hours });
    setSaving(false);
    if (err) return setError(err);
    setError(null);
    setTitle("");
    setEstimate("");
    input.current?.focus();
  }

  // Fälten i rutan har ingen egen fokusram – hela rutan visar fokus i stället (en ram, inte två).
  // "!" behövs eftersom den globala :focus-visible-regeln annars vinner över Tailwinds outline-none.
  const bare = "bg-transparent outline-none! shadow-none!";
  const hasTitle = title.trim() !== "";

  const extras = (
    <div className="flex shrink-0 items-center gap-1">
      <label
        title={tr("Estimat i timmar")}
        className="flex h-7 cursor-text items-center gap-0.5 rounded-md px-2 text-xs text-muted transition-colors focus-within:bg-subtle focus-within:text-ink-2 hover:bg-subtle"
      >
        <input
          inputMode="decimal"
          value={estimate}
          onChange={(e) => setEstimate(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), submit())}
          placeholder="–"
          aria-label={tr("Estimat i timmar")}
          className={`field-sizing-content min-w-[1ch] max-w-12 text-right text-ink tabular-nums placeholder:text-muted ${bare}`}
        />
        {tr("h")}
      </label>
      <AssigneeMenu people={people} value={assignee} onChange={setAssignee} />
    </div>
  );

  const hint = (
    <span className={`flex items-center gap-1 text-[11px] text-muted transition-opacity ${hasTitle ? "opacity-100" : "opacity-50"}`}>
      <kbd className="rounded border border-line bg-subtle px-1 font-sans text-[10px] leading-4 text-ink-2">↵</kbd>
      {tr("Spara")}
    </span>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !onCancel) return;
        e.stopPropagation(); // stäng bara fältet, inte panelen runt omkring
        onCancel();
      }}
    >
      <div
        className={`rounded-xl border border-line bg-surface shadow-sm transition-[border-color,box-shadow] focus-within:border-primary/50 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-primary)_12%,transparent)] ${
          compact ? "px-3 pb-2 pt-2.5" : "flex items-center gap-2 px-4 py-2"
        } ${saving ? "opacity-60" : ""}`}
      >
        <input
          ref={input}
          autoFocus={autoFocus}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={saving}
          placeholder={placeholder ?? tr("Vad ska göras?")}
          aria-label={tr("Titel på nytt ärende")}
          className={`w-full min-w-0 flex-1 text-sm text-ink placeholder:text-muted ${bare} ${compact ? "" : "py-1"}`}
        />
        {compact ? (
          <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
            {extras}
            {hint}
          </div>
        ) : (
          extras
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 px-1 text-xs text-alert">
          {error}
        </p>
      )}
    </form>
  );
}
