"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";
import { BarChart3, CalendarDays, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { LinkSpinner } from "@/components/Spinner";
import { useLocale, useT } from "@/components/LocaleProvider";
import { BILLING_STEPS, formatMoney } from "@/lib/billing";
import type { BillingStep } from "@/lib/billing";

const navBtn = "inline-grid size-[34px] shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink";

/** Steget som visas – läses ur adressen, så att stegbyten (utan omladdning) och bakåtknappen hänger ihop. */
function useStep(): BillingStep {
  const params = useSearchParams();
  return BILLING_STEPS.find((s) => s === params.get("steg")) ?? "underlag";
}

function stepHref(month: string, step: BillingStep) {
  const p = new URLSearchParams({ manad: month });
  if (step !== "underlag") p.set("steg", step);
  return `/fakturering?${p}`;
}

/** Föregående/nästa månad och "faktureringsmånaden" (förra månaden). Man stannar i samma steg. */
export function MonthNav({
  prev,
  next,
  current,
  isCurrent,
  statsHref,
}: {
  prev: string;
  next: string;
  current: string;
  isCurrent: boolean;
  /** Länk till månadens statistik (för den som får se statistik) */
  statsHref?: string | null;
}) {
  const tr = useT();
  const step = useStep();
  const to = (month: string) => stepHref(month, step);
  return (
    <>
      {statsHref && (
        <Link href={statsHref} aria-label={tr("Statistik för månaden")} title={tr("Statistik för månaden")} className={navBtn}>
          <LinkSpinner>
            <BarChart3 size={16} />
          </LinkSpinner>
        </Link>
      )}
      <Link href={to(prev)} aria-label={tr("Förra månaden")} title={tr("Förra månaden")} className={navBtn}>
        <LinkSpinner>
          <ChevronLeft size={16} />
        </LinkSpinner>
      </Link>
      <Link href={to(current)} aria-label={tr("Senaste hela månaden")} title={tr("Senaste hela månaden")} aria-current={isCurrent ? "date" : undefined} className={navBtn}>
        <LinkSpinner>
          <CalendarDays size={16} />
        </LinkSpinner>
      </Link>
      <Link href={to(next)} aria-label={tr("Nästa månad")} title={tr("Nästa månad")} className={navBtn}>
        <LinkSpinner>
          <ChevronRight size={16} />
        </LinkSpinner>
      </Link>
    </>
  );
}

const STEP_TITLE: Record<BillingStep, string> = {
  underlag: "Underlag",
  granska: "Granska",
  godkanda: "Godkända",
  skickade: "Skickade",
};

/**
 * Stegkorten och stegets lista. All data för månaden finns redan på sidan, så ett stegbyte sker direkt
 * i webbläsaren (adressen uppdateras, ingen omladdning). Ny data hämtas bara när något ändras.
 */
export function BillingFlow({
  month,
  steps,
  panels,
}: {
  month: string;
  steps: { key: BillingStep; count: number; amount: number }[];
  panels: Record<BillingStep, ReactNode>;
}) {
  const step = useStep();
  return (
    <>
      <BillingSteps
        current={step}
        steps={steps.map((s) => ({ ...s, href: stepHref(month, s.key) }))}
        onSelect={(href) => window.history.pushState(null, "", href)}
      />
      <div className="mt-8">{panels[step]}</div>
    </>
  );
}

/**
 * Faktureringens fyra steg som kort: nummer, namn, antal och belopp. Klick byter steg.
 * Ett steg utan något kvar (och som ligger före ett steg med innehåll) får en bock – då är det avklarat.
 */
export function BillingSteps({
  current,
  steps,
  onSelect,
}: {
  current: BillingStep;
  steps: { key: BillingStep; href: string; count: number; amount: number }[];
  /** Byter steg utan att ladda om sidan (vanlig länk annars, och alltid vid ⌘-klick) */
  onSelect?: (href: string) => void;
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

          return (
            <li key={s.key} className="relative">
              <Link
                href={s.href}
                onClick={
                  onSelect
                    ? (e: MouseEvent) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        onSelect(s.href);
                      }
                    : undefined
                }
                aria-current={on ? "step" : undefined}
                className={`group flex h-full flex-col gap-2 rounded-xl border bg-surface p-3 transition-colors sm:gap-3 sm:p-4 ${
                  on ? "border-primary shadow-[inset_0_0_0_1px_var(--color-primary)]" : "border-line hover:border-line-strong"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium tabular-nums ${
                      on ? "bg-primary text-on-primary" : done ? "bg-leaf-100 text-leaf-900" : "bg-subtle text-ink-2"
                    }`}
                  >
                    {done ? <Check size={13} strokeWidth={2.5} aria-label={tr("Klart")} /> : i + 1}
                  </span>
                  <LinkSpinner>
                    <span className={`truncate text-sm ${on ? "font-medium text-ink" : "text-ink-2 group-hover:text-ink"}`}>{tr(STEP_TITLE[s.key])}</span>
                  </LinkSpinner>
                  {s.count > 0 && <span className="ml-auto text-xs tabular-nums text-muted">{s.count}</span>}
                </span>
                <span className="block truncate font-display text-lg font-medium tabular-nums tracking-tight sm:text-xl">{formatMoney(s.amount, locale)}</span>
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
