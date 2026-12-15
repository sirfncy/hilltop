"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { ArrowRight, CheckCircle2, FileCheck2, FileClock, Send } from "lucide-react";
import { useLocale, useT } from "@/components/LocaleProvider";
import { ProjectIcon } from "@/components/ProjectIcon";
import { Notice } from "@/components/Notice";
import { Spinner } from "@/components/Spinner";
import { dateLocale } from "@/lib/i18n";
import { formatHoursBilling, formatMoney, invoiceIssues, type InvoiceSummary } from "@/lib/billing";
import { markInvoicesSent } from "@/lib/actions/billing";
import { Chip } from "./BillingBits";

type Mode = "granska" | "godkanda" | "skickade";

const EMPTY: Record<Mode, { title: string; text: string; link: string; Icon: typeof FileClock }> = {
  granska: { title: "Inga utkast att granska", text: "Skapa utkast från underlaget i steg 1.", link: "Till underlaget", Icon: FileClock },
  godkanda: { title: "Inga godkända fakturor väntar", text: "Fakturor hamnar här när de har granskats och godkänts.", link: "Till granskningen", Icon: FileCheck2 },
  skickade: { title: "Inga skickade fakturor för månaden", text: "Godkända fakturor hamnar här när de har skickats.", link: "Till godkända", Icon: CheckCircle2 },
};

/**
 * Steg 2–4: utkast att granska, godkända fakturor att skicka och skickade fakturor.
 * I steg 3 väljer admin fakturor och markerar dem som skickade (blir "Skicka till Fortnox" när kopplingen finns).
 */
export function InvoiceList({ mode, invoices, isAdmin, emptyHref }: { mode: Mode; invoices: InvoiceSummary[]; isAdmin: boolean; emptyHref: string }) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  const fmtDate = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" }) : "–");
  const period = (i: InvoiceSummary) =>
    i.period_end ? new Date(`${i.period_end}T12:00`).toLocaleDateString(loc, { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase()) : "–";

  const sorted = useMemo(() => [...invoices].sort((a, b) => a.project_name.localeCompare(b.project_name, "sv")), [invoices]);
  const canSelect = mode === "godkanda" && isAdmin;
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const chosen = sorted.filter((i) => selected.has(i.id));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const total = sorted.reduce((s, i) => s + i.amount, 0);

  if (!sorted.length) {
    const e = EMPTY[mode];
    return (
      <div className="space-y-4">
        {done && <Notice tone="success">{done}</Notice>}
        <div className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-subtle text-muted">
            <e.Icon size={22} aria-hidden />
          </span>
          <div>
            <p className="text-sm font-medium">{tr(e.title)}</p>
            <p className="mt-1 text-sm text-muted">{tr(e.text)}</p>
          </div>
          <Link href={emptyHref} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
            {tr(e.link)}
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    );
  }

  const markSent = () =>
    startTransition(async () => {
      setError(null);
      const res = await markInvoicesSent(chosen.map((i) => i.id));
      if (res.error) setError(res.error);
      else {
        setSelected(new Set());
        setDone(tr("{n} fakturor markerade som skickade.", { n: res.count ?? chosen.length }));
      }
    });

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allOn = chosen.length === sorted.length;
  // Kolumner: (val) kund, period, kontroll/godkänd/skickad, (Fortnox nr), tid, belopp, pil
  const columns = (canSelect ? 1 : 0) + 3 + (mode === "skickade" ? 2 : 1) + 2;

  return (
    <div className="space-y-4">
      {mode === "godkanda" && (
        <Notice tone="info" title={isAdmin ? tr("Skicka fakturorna") : tr("Admin skickar fakturorna")}>
          {isAdmin
            ? tr("Fortnox-kopplingen kommer snart. Tills vidare: skapa fakturan i Fortnox utifrån underlaget och markera den som skickad här.")
            : tr("Godkända fakturor är låsta. Behöver något ändras kan du öppna fakturan igen så länge den inte är skickad.")}
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="success">{done}</Notice>}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              {canSelect && (
                <th scope="col" className="w-12 py-3 pl-4 pr-0 sm:pl-5">
                  <input
                    type="checkbox"
                    aria-label={tr("Välj alla")}
                    checked={allOn}
                    onChange={() => setSelected(allOn ? new Set() : new Set(sorted.map((i) => i.id)))}
                    className="size-4 accent-[var(--color-primary)]"
                  />
                </th>
              )}
              <th scope="col" className={`py-3 font-medium ${canSelect ? "px-3" : "pl-4 pr-3 sm:pl-5"}`}>{tr("Kund")}</th>
              <th scope="col" className="hidden px-3 py-3 font-medium md:table-cell">{tr("Period")}</th>
              {mode === "granska" && <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">{tr("Att kontrollera")}</th>}
              {mode === "godkanda" && <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">{tr("Godkänd")}</th>}
              {mode === "skickade" && <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">{tr("Skickad")}</th>}
              {mode === "skickade" && <th scope="col" className="hidden px-3 py-3 font-medium sm:table-cell">{tr("Fortnox nr")}</th>}
              <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell">{tr("Tid")}</th>
              <th scope="col" className="px-3 py-3 text-right font-medium">{tr("Belopp")}</th>
              <th scope="col" className="w-10 py-3 pr-3 sm:pr-4">
                <span className="sr-only">{tr("Öppna")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((i) => {
              const issues = invoiceIssues(i);
              return (
                <tr key={i.id} className="group relative border-b border-line last:border-0 hover:bg-subtle/60">
                  {canSelect && (
                    <td className="w-12 py-3 pl-4 pr-0 sm:pl-5">
                      <input
                        type="checkbox"
                        checked={selected.has(i.id)}
                        onChange={() => toggle(i.id)}
                        aria-label={tr("Välj {name}", { name: i.project_name })}
                        className="relative z-10 size-4 accent-[var(--color-primary)]"
                      />
                    </td>
                  )}
                  <td className={`py-3 ${canSelect ? "px-3" : "pl-4 pr-3 sm:pl-5"}`}>
                    <Link href={`/fakturering/${i.id}`} className="flex items-center gap-2.5 after:absolute after:inset-0">
                      <ProjectIcon name={i.project_name} src={i.icon_url} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{i.project_name}</span>
                        <span className="block truncate text-xs text-muted">{i.manager_name ?? tr("Ingen projektledare")}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="hidden px-3 py-3 text-ink-2 md:table-cell">{period(i)}</td>
                  {mode === "granska" && (
                    <td className="hidden px-3 py-3 lg:table-cell">
                      <div className="flex flex-wrap gap-1.5">
                        {issues.length ? issues.map((x) => <Chip key={x} tone={x.startsWith("Fortnox") ? "warning" : "error"}>{tr(x)}</Chip>) : <Chip tone="success">{tr("Redo att godkänna")}</Chip>}
                      </div>
                    </td>
                  )}
                  {mode === "godkanda" && (
                    <td className="hidden px-3 py-3 text-ink-2 lg:table-cell">
                      <span className="block">{fmtDate(i.approved_at)}</span>
                      <span className="block text-xs text-muted">{i.approved_by_name}</span>
                      {!i.fortnox_customer_number && (
                        <span className="mt-1 block">
                          <Chip tone="warning">{tr("Fortnox kundnummer saknas")}</Chip>
                        </span>
                      )}
                    </td>
                  )}
                  {mode === "skickade" && (
                    <td className="hidden px-3 py-3 text-ink-2 lg:table-cell">
                      <span className="block">{fmtDate(i.sent_at)}</span>
                      <span className="block text-xs text-muted">{i.sent_by_name}</span>
                    </td>
                  )}
                  {mode === "skickade" && <td className="hidden px-3 py-3 tabular-nums text-ink-2 sm:table-cell">{i.fortnox_document_number ?? "–"}</td>}
                  <td className="hidden whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-2 sm:table-cell">{formatHoursBilling(i.hours, locale)}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">{formatMoney(i.amount, locale)}</td>
                  <td className="w-10 py-3 pr-3 text-right text-muted sm:pr-4">
                    <ArrowRight size={15} className="inline transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-strong bg-subtle">
              <th scope="row" colSpan={columns - 2} className="py-3.5 pl-4 pr-3 text-left font-medium sm:pl-5">
                {tr("Totalt exkl. moms")}
              </th>
              <td className="whitespace-nowrap px-3 py-3.5 text-right text-base font-medium tabular-nums">{formatMoney(total, locale)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {canSelect && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow-float)] sm:px-5">
          <p className="text-sm text-ink-2">
            {chosen.length
              ? tr("{n} valda · {amount}", { n: chosen.length, amount: formatMoney(chosen.reduce((s, i) => s + i.amount, 0), locale) })
              : tr("Välj fakturor som har skickats")}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled
              title={tr("Kommer när Fortnox är kopplat")}
              className="hidden items-center gap-2 rounded-md border border-line px-3 py-2 text-sm text-disabled-ink sm:inline-flex"
            >
              <Send size={14} />
              {tr("Skicka till Fortnox")}
            </button>
            <button
              type="button"
              onClick={markSent}
              disabled={!chosen.length || pending}
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {pending && <Spinner size={14} />}
              {tr("Markera som skickade")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
