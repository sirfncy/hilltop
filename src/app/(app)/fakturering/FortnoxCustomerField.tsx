"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, Search } from "lucide-react";
import { useT } from "@/components/LocaleProvider";
import { Spinner } from "@/components/Spinner";
import { checkFortnoxCustomer, findFortnoxCustomers } from "@/lib/actions/fortnox";
import type { FortnoxCustomer } from "@/lib/fortnox";
import { safeAction } from "@/lib/safeAction";

const input = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Fortnox kundnummer med sök i Fortnox (när Fortnox är kopplat): skriv ett namn eller nummer och välj kunden.
 * Ett nummer som skrivs in för hand kontrolleras mot Fortnox när fältet lämnas.
 */
export function FortnoxCustomerField({
  value,
  onChange,
  onPick,
  searchFirst,
  connected,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Vald kund (t.ex. för att fylla i Er referens) */
  onPick?: (c: FortnoxCustomer) => void;
  /** Sökordet när sökningen öppnas – kundens namn i Hilltop */
  searchFirst: string;
  connected: boolean;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(searchFirst);
  const [hits, setHits] = useState<FortnoxCustomer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ number: string; customer: FortnoxCustomer | null } | null>(null);
  const [searching, startSearch] = useTransition();
  const seq = useRef(0);

  const search = (q: string) => {
    const n = ++seq.current;
    startSearch(async () => {
      const res = await safeAction(findFortnoxCustomers(q));
      if (n !== seq.current) return;
      setError(res.error ?? null);
      setHits(res.customers ?? []);
    });
  };

  // Sök när sökordet ändras (lite fördröjt, så att det inte blir ett anrop per tangent)
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => search(query), 250);
    return () => clearTimeout(t);
  }, [open, query]);

  const check = async (number: string) => {
    if (!connected || !number.trim()) {
      setFound(null);
      return;
    }
    const res = await safeAction(checkFortnoxCustomer(number));
    if (!res.error) setFound({ number: number.trim(), customer: res.customer ?? null });
  };

  const pick = (c: FortnoxCustomer) => {
    onChange(c.number);
    onPick?.(c);
    setFound({ number: c.number, customer: c });
    setOpen(false);
  };

  const current = found && found.number === value.trim() ? found : null;

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          id="bs-fortnox"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => void check(e.target.value)}
          placeholder={tr("t.ex. 1042")}
          className={`${input} tabular-nums`}
        />
        {connected && (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`${btn} shrink-0 whitespace-nowrap`}>
            <Search size={14} />
            {tr("Sök i Fortnox")}
          </button>
        )}
      </div>
      {current && (
        <p className={`text-xs ${current.customer ? "text-leaf-900" : "text-alert"}`}>
          {current.customer ? `${current.customer.name}${current.customer.organisation_number ? ` · ${current.customer.organisation_number}` : ""}` : tr("Kundnumret finns inte i Fortnox")}
        </p>
      )}
      {open && (
        <div className="rounded-lg border border-line bg-surface">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <Search size={14} className="text-muted" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr("Kundens namn eller nummer")}
              aria-label={tr("Sök kund i Fortnox")}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
            {searching && <Spinner size={14} />}
          </div>
          {error ? (
            <p className="px-3 py-3 text-sm text-alert">{error}</p>
          ) : hits && hits.length === 0 && !searching ? (
            <p className="px-3 py-3 text-sm text-muted">{tr("Inga kunder i Fortnox matchar.")}</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto py-1">
              {(hits ?? []).map((c) => (
                <li key={c.number}>
                  <button type="button" onClick={() => pick(c)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-subtle">
                    <span className="w-12 shrink-0 tabular-nums text-muted">{c.number}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{c.name}</span>
                      {(c.organisation_number || c.email) && <span className="block truncate text-xs text-muted">{[c.organisation_number, c.email].filter(Boolean).join(" · ")}</span>}
                    </span>
                    {!c.active && <span className="text-xs text-muted">{tr("Inaktiv")}</span>}
                    {value.trim() === c.number && <Check size={14} className="text-primary" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
