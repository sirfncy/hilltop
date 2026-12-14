"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Clock, LifeBuoy, Star } from "lucide-react";
import { SUPPORT_TYPES, shortDuration, slaState, supportType } from "@/lib/support";
import type { SupportInfo, SupportType, Task } from "@/lib/types";
import { useT } from "./LocaleProvider";
import { useClickOutside } from "./TaskBits";

/** Klockslag som uppdateras varje minut – för nedräkningar mot måltiden. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Liten markering: det här är ett supportärende. */
export function SupportMark({ withLabel = false }: { withLabel?: boolean }) {
  const tr = useT();
  return (
    <span
      className="inline-flex items-center gap-1 rounded bg-support-soft px-1.5 py-0.5 text-[11px] font-medium text-support-ink"
      title={tr("Supportärende")}
    >
      <LifeBuoy size={12} aria-hidden />
      {withLabel ? tr("Support") : <span className="sr-only">{tr("Supportärende")}</span>}
    </span>
  );
}

/** Typ av supportärende med ikon, t.ex. "Fel". */
export function SupportTypeChip({ type, className = "" }: { type: SupportType; className?: string }) {
  const tr = useT();
  const t = supportType(type);
  const Icon = t.icon;
  return (
    <span className={`inline-flex items-center gap-1 text-xs text-ink-2 ${className}`}>
      <Icon size={13} className="text-muted" aria-hidden />
      {tr(t.label)}
    </span>
  );
}

/**
 * Hur det går mot svarstiden: "3 h över tid", "5 h kvar" – och när ärendet påbörjats "Inom tid"/"Över tid".
 * Över tid = röd, snart över tid = gul, i fas = neutral.
 */
export function SlaBadge({
  support,
  status,
  createdAt,
  size = "sm",
}: {
  support: SupportInfo;
  status: Task["status"];
  createdAt?: string;
  size?: "sm" | "md";
}) {
  const tr = useT();
  const now = useNow();
  const s = slaState(support, status, createdAt, now);
  if (s.kind === "none") return null;
  const pad = size === "md" ? "px-2 py-1 text-xs" : "px-1.5 py-0.5 text-[11px]";
  if (s.kind === "started") {
    return (
      <span className={`inline-flex items-center gap-1 rounded font-medium ${pad} ${s.met ? "bg-sla-ok-bg text-sla-ok-fg" : "bg-sla-late-bg text-sla-late-fg"}`}>
        {s.met ? <Check size={12} aria-hidden /> : <Clock size={12} aria-hidden />}
        {s.met ? tr("Inom tid") : tr("Över tid")}
      </span>
    );
  }
  const tone =
    s.kind === "breached" ? "bg-sla-late-bg text-sla-late-fg" : s.kind === "risk" ? "bg-sla-risk-bg text-sla-risk-fg" : "bg-subtle text-ink-2";
  const label = s.kind === "breached" ? tr("{time} över tid", { time: shortDuration(s.ms) }) : tr("{time} kvar", { time: shortDuration(s.ms) });
  return (
    <span suppressHydrationWarning className={`inline-flex items-center gap-1 rounded font-medium tabular-nums ${pad} ${tone}`} title={tr("Tid kvar att påbörja ärendet")}>
      <Clock size={12} aria-hidden />
      {label}
    </span>
  );
}

/** Välj typ (för anställda). */
export function SupportTypeMenu({ value, onChange, disabled = false }: { value: SupportType; onChange: (type: SupportType) => void; disabled?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));
  const current = supportType(value);
  const Icon = current.icon;
  if (disabled) return <SupportTypeChip type={value} />;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={tr("Typ: {label}. Byt", { label: tr(current.label) })}
        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm transition-colors hover:bg-line"
      >
        <Icon size={14} className="text-muted" aria-hidden />
        {tr(current.label)}
        <ChevronDown size={12} className="text-muted" aria-hidden />
      </button>
      {open && (
        <ul role="listbox" aria-label={tr("Välj typ")} className="absolute left-0 z-30 mt-1 w-48 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {SUPPORT_TYPES.map((t) => {
            const TIcon = t.icon;
            return (
              <li key={t.key} role="option" aria-selected={t.key === value}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (t.key !== value) onChange(t.key);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
                >
                  <TIcon size={14} className="text-muted" aria-hidden />
                  <span className="flex-1">{tr(t.label)}</span>
                  {t.key === value && <Check size={14} className="text-primary" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Betyg 1–5 som stjärnor (bara visning). */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const tr = useT();
  return (
    <span role="img" aria-label={tr("{n} av 5", { n: value })} className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={size} aria-hidden className={i <= value ? "fill-sun-700 text-sun-700" : "text-line-strong"} />
      ))}
    </span>
  );
}

/** Välj betyg 1–5. */
export function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const tr = useT();
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div role="radiogroup" aria-label={tr("Betyg")} className="inline-flex items-center gap-1" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          aria-label={tr("{n} av 5", { n: i })}
          onMouseEnter={() => setHover(i)}
          onClick={() => onChange(i)}
          className="rounded p-0.5 transition-transform hover:scale-110"
        >
          <Star size={22} aria-hidden className={i <= shown ? "fill-sun-700 text-sun-700" : "text-line-strong"} />
        </button>
      ))}
    </div>
  );
}
