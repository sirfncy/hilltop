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

  const extras = (
    <div className="flex shrink-0 items-center gap-1">
      <label className="flex items-baseline gap-0.5 rounded-md px-1 py-0.5 text-xs text-muted focus-within:bg-subtle hover:bg-subtle">
        <input
          inputMode="decimal"
          value={estimate}
          onChange={(e) => setEstimate(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), submit())}
          placeholder="–"
          aria-label={tr("Estimat i timmar")}
          className="field-sizing-content min-w-[1ch] max-w-12 bg-transparent text-right text-ink outline-none placeholder:text-muted"
        />
        {tr("h")}
      </label>
      <AssigneeMenu people={people} value={assignee} onChange={setAssignee} />
    </div>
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
        className={`rounded-lg border border-line bg-surface focus-within:border-primary ${
          compact ? "px-3 py-2" : "flex items-center gap-2 px-4 py-2.5"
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
          className="w-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
        />
        {compact ? <div className="mt-2 flex items-center justify-between">{extras}<span className="text-[11px] text-muted">{tr("Enter sparar")}</span></div> : extras}
      </div>
      {error && (
        <p role="alert" className="mt-1 px-1 text-xs text-alert">
          {error}
        </p>
      )}
    </form>
  );
}
