"use client";

import { useState } from "react";
import { PiggyBank } from "lucide-react";

type Budget = { label: string; overBudget: boolean };

type Props = {
  row: { name: string; code: string | null };
  planned: string;
  worked: string;
  amount: string;
  /** Fakturerat och det som är kvar (null = fakturering visas inte för perioden) */
  invoiced?: { amount: string; left: string | null } | null;
  subs: { id: string; name: string; worked: string; budget?: Budget | null }[];
  showLabel: string;
  hideLabel: string;
  /** Satt bara när något av kundens projekt gått över sin budget */
  budget?: Budget | null;
};

/** Projektrad som kan fällas ut för att visa timmar per delprojekt. */
export function StatsRowItem({ row, planned, worked, amount, invoiced, subs, showLabel, hideLabel, budget }: Props) {
  const [open, setOpen] = useState(false);
  const expandable = subs.length > 0;
  return (
    <>
      <tr className="border-b border-line last:border-0">
        <td className="px-3 py-3 sm:px-5">
          <div className="flex items-center gap-2">
          {expandable ? (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-label={open ? hideLabel : showLabel}
              className="-ml-1 inline-flex items-center gap-1.5 rounded px-1 text-left leading-6 hover:text-primary"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`}>
                <path d="M4 2.5 8 6l-4 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {row.name}
            </button>
          ) : (
            <span className="pl-[18px] leading-tight sm:leading-6">{row.name}</span>
          )}
          {row.code && <span className="hidden text-xs text-muted sm:inline">{row.code}</span>}
          {budget && <BudgetBadge budget={budget} />}
          </div>
        </td>
        <td className="hidden px-3 py-3 text-right tabular-nums text-ink-2 sm:table-cell sm:px-5">{planned}</td>
        <td className="px-3 py-3 sm:px-5 text-right tabular-nums">{worked}</td>
        <td className="px-3 py-3 sm:px-5 text-right tabular-nums">{amount}</td>
        {invoiced && (
          <td className="hidden px-3 py-3 text-right tabular-nums md:table-cell sm:px-5">
            {invoiced.amount}
            {invoiced.left && <span className="block text-xs text-muted">{invoiced.left}</span>}
          </td>
        )}
      </tr>
      {open &&
        subs.map((s) => (
          <tr key={s.id} className="border-b border-line bg-subtle text-ink-2 last:border-0">
            <td className="py-2 pl-9 pr-3 text-[13px] sm:pl-12 sm:pr-5">
              <div className="flex items-center gap-2">
                {s.name}
                {s.budget && <BudgetBadge budget={s.budget} />}
              </div>
            </td>
            <td className="hidden px-3 py-2 sm:table-cell sm:px-5" />
            <td className="px-3 py-2 sm:px-5 text-right text-[13px] tabular-nums">{s.worked}</td>
            <td className="px-3 py-2 sm:px-5" />
            {invoiced && <td className="hidden px-3 py-2 md:table-cell sm:px-5" />}
          </tr>
        ))}
    </>
  );
}

/** Spargris med budgetläget i en tooltip; röd när budgeten är överskriden. */
function BudgetBadge({ budget }: { budget: Budget }) {
  return (
    <span tabIndex={0} className={`group relative grid size-6 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary ${budget.overBudget ? "bg-epic-red-bg text-alert" : "bg-surface text-muted"}`}>
      <PiggyBank size={14} aria-hidden />
      <span className="sr-only">{budget.label}</span>
      <span
        aria-hidden
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs text-surface opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus:opacity-100"
      >
        {budget.label}
      </span>
    </span>
  );
}
