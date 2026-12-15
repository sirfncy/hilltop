"use client";

import Link from "next/link";
import { CalendarDays, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { LinkSpinner } from "@/components/Spinner";
import { useLocale, useT } from "@/components/LocaleProvider";
import { formatMoney } from "@/lib/billing";
import type { BillingStep } from "@/lib/billing";

const navBtn = "inline-grid size-[34px] shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink";

/** Föregående/nästa månad och "faktureringsmånaden" (förra månaden). */
export function MonthNav({ prev, next, current, isCurrent }: { prev: string; next: string; current: string; isCurrent: boolean }) {
  const tr = useT();
  return (
    <>
      <Link href={prev} aria-label={tr("Förra månaden")} title={tr("Förra månaden")} className={navBtn}>
        <LinkSpinner>
          <ChevronLeft size={16} />
        </LinkSpinner>
      </Link>
      <Link href={current} aria-label={tr("Senaste hela månaden")} title={tr("Senaste hela månaden")} aria-current={isCurrent ? "date" : undefined} className={navBtn}>
        <LinkSpinner>
          <CalendarDays size={16} />
        </LinkSpinner>
      </Link>
      <Link href={next} aria-label={tr("Nästa månad")} title={tr("Nästa månad")} className={navBtn}>
        <LinkSpinner>
          <ChevronRight size={16} />
        </LinkSpinner>
      </Link>
    </>
  );
}

const STEP_TEXT: Record<BillingStep, { title: string; hint: string }> = {
  underlag: { title: "Underlag", hint: "Välj kunder att fakturera" },
  granska: { title: "Granska", hint: "Kontrollera tid och rader" },
  godkanda: { title: "Godkända", hint: "Redo att skickas" },
  skickade: { title: "Skickade", hint: "Inget skickat än" },
};

const UNIT: Record<string, [string, string]> = {
  kunder: ["{n} kund", "{n} kunder"],
  utkast: ["{n} utkast", "{n} utkast"],
  fakturor: ["{n} faktura", "{n} fakturor"],
};

/**
 * Faktureringens fyra steg som en rad kort: nummer, namn, antal och belopp. Klick byter steg.
 * Ett steg utan något kvar (och som ligger före ett steg med innehåll) får en bock – då är det avklarat.
 */
export function BillingSteps({
  current,
  steps,
}: {
  current: BillingStep;
  steps: { key: BillingStep; href: string; count: number; amount: number; unit: keyof typeof UNIT }[];
}) {
  const tr = useT();
  const locale = useLocale();
  const lastWithItems = steps.reduce((last, s, i) => (s.count > 0 ? i : last), -1);
  return (
    <nav aria-label={tr("Steg i faktureringen")}>
      <ol className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
        {steps.map((s, i) => {
          const on = s.key === current;
          const done = s.count === 0 && i < lastWithItems;
          const text = STEP_TEXT[s.key];
          return (
            <li key={s.key} className="relative">
              <Link
                href={s.href}
                aria-current={on ? "step" : undefined}
                className={`group flex h-full flex-col gap-3 rounded-xl border bg-surface p-4 transition-colors ${
                  on ? "border-primary shadow-[inset_0_0_0_1px_var(--color-primary)]" : "border-line hover:border-line-strong"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium tabular-nums ${
                      on ? "bg-primary text-on-primary" : done ? "bg-leaf-100 text-leaf-900" : "bg-subtle text-ink-2"
                    }`}
                  >
                    {done ? <Check size={13} strokeWidth={2.5} aria-label={tr("Klart")} /> : i + 1}
                  </span>
                  <LinkSpinner>
                    <span className={`text-sm ${on ? "font-medium text-ink" : "text-ink-2 group-hover:text-ink"}`}>{tr(text.title)}</span>
                  </LinkSpinner>
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-xl font-medium tabular-nums tracking-tight">{formatMoney(s.amount, locale)}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted">
                    {s.count ? tr(UNIT[s.unit][s.count === 1 ? 0 : 1], { n: s.count }) : tr(text.hint)}
                  </span>
                </span>
              </Link>
              {i < steps.length - 1 && (
                <ChevronRight aria-hidden size={14} className="absolute -right-[11px] top-1/2 z-10 hidden -translate-y-1/2 text-line-strong lg:block" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
