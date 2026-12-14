"use client";

import { useState } from "react";

type Props = {
  row: { name: string; code: string | null };
  planned: string;
  worked: string;
  amount: string;
  subs: { id: string; name: string; worked: string }[];
  showLabel: string;
  hideLabel: string;
  /** Satt bara när projektet har en budget */
  budget?: { label: string; overBudget: boolean } | null;
};

/** Projektrad som kan fällas ut för att visa timmar per delprojekt. */
export function StatsRowItem({ row, planned, worked, amount, subs, showLabel, hideLabel, budget }: Props) {
  const [open, setOpen] = useState(false);
  const expandable = subs.length > 0;
  return (
    <>
      <tr className="border-b border-line last:border-0">
        <td className="px-5 py-3">
          {expandable ? (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-label={open ? hideLabel : showLabel}
              className="-ml-1 inline-flex items-center gap-1.5 rounded px-1 text-left hover:text-primary"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`}>
                <path d="M4 2.5 8 6l-4 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {row.name}
            </button>
          ) : (
            <span className="pl-[18px]">{row.name}</span>
          )}
          {row.code && <span className="ml-2 text-xs text-muted">{row.code}</span>}
          {budget && <span className={`ml-2 text-xs ${budget.overBudget ? "text-alert" : "text-muted"}`}>{budget.label}</span>}
        </td>
        <td className="px-5 py-3 text-right tabular-nums text-ink-2">{planned}</td>
        <td className="px-5 py-3 text-right tabular-nums">{worked}</td>
        <td className="px-5 py-3 text-right tabular-nums">{amount}</td>
      </tr>
      {open &&
        subs.map((s) => (
          <tr key={s.id} className="border-b border-line bg-subtle text-ink-2 last:border-0">
            <td className="py-2 pl-12 pr-5 text-[13px]">{s.name}</td>
            <td className="px-5 py-2" />
            <td className="px-5 py-2 text-right text-[13px] tabular-nums">{s.worked}</td>
            <td className="px-5 py-2" />
          </tr>
        ))}
    </>
  );
}
