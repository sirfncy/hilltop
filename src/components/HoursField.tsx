"use client";

import { useState } from "react";
import { useT } from "./LocaleProvider";

/** "1,5", "1.5", "1:30" eller "90m" → timmar. null om det inte går att tolka. */
export function parseHours(text: string) {
  const t = text.trim().toLowerCase().replace(",", ".");
  if (!t) return null;
  const clock = t.match(/^(\d{1,2}):(\d{2})$/);
  if (clock) return Number(clock[2]) < 60 ? Number(clock[1]) + Number(clock[2]) / 60 : null;
  const minutes = t.match(/^(\d+)\s*m(in)?$/);
  if (minutes) return Number(minutes[1]) / 60;
  // Bara vanliga tal – "1e2" och "0x10" ska inte bli 100 respektive 16 timmar
  const plain = t.replace(/\s*h$/, "");
  return /^\d+\.?\d*$|^\.\d+$/.test(plain) ? Number(plain) : null;
}

export const hoursText = (h: number) => String(h).replace(".", ",");

export const isQuarter = (h: number) => Number.isInteger(Math.round(h * 4 * 1000) / 1000);

/**
 * Tidsfältet: skriv 1,5 / 1:30 / 90m och se direkt vad det blir i timmar och minuter.
 * Används både när man rapporterar tid och när man estimerar ett ärende.
 * Styrt (value/onChange) eller självständigt (initial + onCommit, sparar vid blur/Enter).
 */
export function HoursField({
  value,
  onChange,
  initial,
  onCommit,
  requireQuarters = false,
  required = false,
  placeholder,
  inputRef,
  id,
  className = "w-40",
  emptyUnitLabel,
}: {
  value?: string;
  onChange?: (text: string) => void;
  /** Självständigt läge: startvärde i timmar */
  initial?: number | null;
  onCommit?: (hours: number | null) => void;
  requireQuarters?: boolean;
  required?: boolean;
  placeholder?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  id?: string;
  className?: string;
  /** Text bredvid fältet innan något är skrivet. Standard: "timmar" */
  emptyUnitLabel?: string;
}) {
  const tr = useT();
  const [own, setOwn] = useState(initial == null ? "" : hoursText(initial));
  const text = value ?? own;
  const hours = parseHours(text);
  const bad = text.trim() !== "" && (hours == null || hours < 0 || (requireQuarters && hours > 0 && !isQuarter(hours)));

  const set = (t: string) => (onChange ? onChange(t) : setOwn(t));
  const commit = () => {
    if (!onCommit) return;
    if (text.trim() === "") return initial != null && onCommit(null);
    if (bad || hours == null) return setOwn(initial == null ? "" : hoursText(initial));
    if (hours !== initial) onCommit(hours);
  };

  return (
    <span className="flex items-center gap-2">
      <input
        id={id}
        ref={inputRef}
        value={text}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (onCommit && e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        inputMode="decimal"
        required={required}
        placeholder={placeholder ?? tr("t.ex. 1,5 eller 1:15")}
        aria-invalid={bad || undefined}
        className={`rounded-lg border border-line px-3 py-2 outline-none focus:border-primary ${className}`}
      />
      <span className={`shrink-0 text-sm ${bad ? "text-alert" : "text-muted"}`}>
        {hours == null || hours <= 0
          ? (emptyUnitLabel ?? tr("timmar"))
          : bad
            ? tr("Bara hela kvartar")
            : tr("= {h} h {m} min", { h: Math.floor(hours), m: Math.round((hours % 1) * 60) })}
      </span>
    </span>
  );
}
