"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { ArrowRight, Check, CheckCircle2, FileCheck2, FileClock, Send } from "lucide-react";
import { useLocale, useT } from "@/components/LocaleProvider";
import { ProjectIcon } from "@/components/ProjectIcon";
import { Notice } from "@/components/Notice";
import { Spinner } from "@/components/Spinner";
import { dateLocale } from "@/lib/i18n";
import { formatHoursBilling, formatMoney, fortnoxReady, invoiceIssues, type FortnoxInfo, type InvoiceSummary, type PreviousInvoice } from "@/lib/billing";
import { approveInvoices, markInvoicesSent } from "@/lib/actions/billing";
import { sendInvoicesToFortnox, type SendResult } from "@/lib/actions/fortnox";
import { ChangeVsPrevious, Chip } from "./BillingBits";

type Mode = "granska" | "godkanda" | "skickade";

const EMPTY: Record<Mode, { title: string; Icon: typeof FileClock }> = {
  granska: { title: "Inga utkast att granska", Icon: FileClock },
  godkanda: { title: "Inga godkända fakturor", Icon: FileCheck2 },
  skickade: { title: "Inget skickat för månaden", Icon: CheckCircle2 },
};

const primaryBtn =
  "inline-flex items-center gap-2 whitespace-nowrap rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";
const quietBtn =
  "inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:text-disabled-ink";

/**
 * Steg 2–4: utkast att granska, godkända fakturor att skicka och skickade fakturor.
 * Steg 2: välj utkast och godkänn dem direkt (de som har allt som krävs).
 * Steg 3: admin väljer fakturor och skickar dem till Fortnox eller markerar dem som skickade.
 */
export function InvoiceList({
  mode,
  invoices,
  isAdmin,
  emptyHref,
  emptyLabel,
  fortnox = null,
  previous = {},
}: {
  mode: Mode;
  invoices: InvoiceSummary[];
  isAdmin: boolean;
  emptyHref: string;
  emptyLabel: string;
  fortnox?: FortnoxInfo | null;
  /** Kundens förra faktura per faktura-id */
  previous?: Record<string, PreviousInvoice>;
}) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  const fmtDate = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short" }) : "–");
  const period = (i: InvoiceSummary) =>
    i.period_end ? new Date(`${i.period_end}T12:00`).toLocaleDateString(loc, { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase()) : "–";

  const sorted = useMemo(() => [...invoices].sort((a, b) => a.project_name.localeCompare(b.project_name, "sv")), [invoices]);
  const canSelect = mode === "granska" || (mode === "godkanda" && isAdmin);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const chosen = sorted.filter((i) => selected.has(i.id));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<SendResult[]>([]);
  const [busy, setBusy] = useState<"send" | "mark" | "approve" | null>(null);
  const [pending, startTransition] = useTransition();
  const canFortnox = isAdmin && fortnoxReady(fortnox);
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
          <p className="text-sm font-medium">{tr(e.title)}</p>
          <Link href={emptyHref} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
            {tr(emptyLabel)}
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    );
  }

  // Det som stoppar ett godkännande (Fortnox-numret behövs först när fakturan skickas)
  const blocking = (i: InvoiceSummary) => invoiceIssues(i).filter((x) => !x.startsWith("Fortnox"));
  const approvable = chosen.filter((i) => blocking(i).length === 0);
  // Fakturor utan Fortnox kundnummer kan inte skickas dit
  const sendable = chosen.filter((i) => i.fortnox_customer_number && i.fortnox_status !== "sending");

  const begin = (key: typeof busy) => {
    setBusy(key);
    setError(null);
    setDone(null);
    setFailed([]);
  };

  const approve = () => {
    begin("approve");
    startTransition(async () => {
      const res = await approveInvoices(approvable.map((i) => i.id));
      if (res.error) setError(res.error);
      if (res.count) {
        setSelected(new Set());
        setDone(res.count === 1 ? tr("1 faktura godkänd.") : tr("{n} fakturor godkända.", { n: res.count }));
      }
    });
  };

  const markSent = () => {
    begin("mark");
    startTransition(async () => {
      const res = await markInvoicesSent(chosen.map((i) => i.id));
      if (res.error) setError(res.error);
      else {
        setSelected(new Set());
        setDone(tr("{n} fakturor markerade som skickade.", { n: res.count ?? chosen.length }));
      }
    });
  };

  // Skickar de valda (bara de som kan skickas). Det som gick fram flyttas till Skickade; resten står kvar med felet.
  const send = () => {
    begin("send");
    startTransition(async () => {
      const res = await sendInvoicesToFortnox(sendable.map((i) => i.id));
      if (res.error) {
        setError(res.error);
        return;
      }
      const ok = (res.results ?? []).filter((r) => r.document_number);
      const bad = (res.results ?? []).filter((r) => r.error);
      setSelected(new Set(bad.map((r) => r.id)));
      setFailed(bad);
      if (ok.length)
        setDone(
          ok.length === 1
            ? tr("{name} skapades i Fortnox som faktura {nr}.", { name: ok[0].name, nr: ok[0].document_number ?? "" })
            : tr("{n} fakturor skapades i Fortnox (nr {nrs}).", { n: ok.length, nrs: ok.map((r) => r.document_number).join(", ") }),
        );
    });
  };

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allOn = chosen.length === sorted.length;

  /** Varningar och status per faktura – under namnet i mobil, i egen kolumn på stora skärmar. */
  const chips = (i: InvoiceSummary) => {
    const out: React.ReactNode[] = [];
    if (mode === "granska") for (const x of invoiceIssues(i)) out.push(<Chip key={x} tone={x.startsWith("Fortnox") ? "warning" : "error"}>{tr(x)}</Chip>);
    if (mode === "godkanda") {
      if (!i.fortnox_customer_number) out.push(<Chip key="fx" tone="warning">{tr("Fortnox-nr saknas")}</Chip>);
      if (i.fortnox_status === "sending") out.push(<Chip key="sending" tone="info">{tr("Skickas till Fortnox…")}</Chip>);
      if (i.fortnox_status === "error")
        out.push(
          <Chip key="err" tone="error" title={i.fortnox_error ?? undefined}>
            {tr("Gick inte att skicka")}
          </Chip>,
        );
    }
    return out;
  };

  const dateCol = mode === "godkanda" ? tr("Godkänd") : mode === "skickade" ? tr("Skickad") : null;

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="success">{done}</Notice>}
      {failed.length > 0 && (
        <Notice tone="error" title={failed.length === 1 ? tr("En faktura kunde inte skickas") : tr("{n} fakturor kunde inte skickas", { n: failed.length })}>
          <ul className="list-disc pl-4">
            {failed.map((f) => (
              <li key={f.id}>
                {f.name}: {f.error}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              {canSelect && (
                <th scope="col" className="w-10 py-3 pl-4 pr-0 sm:w-12 sm:pl-5">
                  <input
                    type="checkbox"
                    aria-label={tr("Välj alla")}
                    checked={allOn}
                    onChange={() => setSelected(allOn ? new Set() : new Set(sorted.map((i) => i.id)))}
                    className="size-4 accent-[var(--color-primary)]"
                  />
                </th>
              )}
              <th scope="col" className={`py-3 font-medium ${canSelect ? "px-2 sm:px-3" : "pl-4 pr-3 sm:pl-5"}`}>{tr("Kund")}</th>
              <th scope="col" className="hidden px-3 py-3 font-medium md:table-cell">{tr("Period")}</th>
              {mode !== "skickade" && <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell"><span className="sr-only">{tr("Status")}</span></th>}
              {dateCol && <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">{dateCol}</th>}
              {mode === "skickade" && <th scope="col" className="hidden px-3 py-3 font-medium sm:table-cell">{tr("Fortnox nr")}</th>}
              <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell">{tr("Tid")}</th>
              <th scope="col" className="px-2 py-3 text-right font-medium sm:px-3">{tr("Belopp")}</th>
              <th scope="col" className="w-8 py-3 pr-3 sm:w-10 sm:pr-4">
                <span className="sr-only">{tr("Öppna")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((i) => {
              const c = chips(i);
              return (
                <tr key={i.id} className="group relative border-b border-line last:border-0 hover:bg-subtle/60">
                  {canSelect && (
                    <td className="w-10 py-3 pl-4 pr-0 align-top sm:w-12 sm:pl-5">
                      <input
                        type="checkbox"
                        checked={selected.has(i.id)}
                        onChange={() => toggle(i.id)}
                        aria-label={tr("Välj {name}", { name: i.project_name })}
                        className="relative z-10 mt-2 size-4 accent-[var(--color-primary)]"
                      />
                    </td>
                  )}
                  <td className={`py-3 align-top ${canSelect ? "px-2 sm:px-3" : "pl-4 pr-3 sm:pl-5"}`}>
                    <Link href={`/fakturering/${i.id}`} className="flex items-center gap-2.5 after:absolute after:inset-0">
                      <ProjectIcon name={i.project_name} src={i.icon_url} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{i.project_name}</span>
                        <span className="block truncate text-xs text-muted">{i.manager_name ?? tr("Ingen projektledare")}</span>
                      </span>
                    </Link>
                    {c.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5 lg:hidden">{c}</div>}
                  </td>
                  <td className="hidden px-3 py-3 align-top text-ink-2 md:table-cell">
                    <span className="mt-2 inline-block">{period(i)}</span>
                  </td>
                  {mode !== "skickade" && (
                    <td className="hidden px-3 py-3 align-top lg:table-cell">
                      <div className="mt-1.5 flex flex-wrap gap-1.5">{c}</div>
                    </td>
                  )}
                  {dateCol && (
                    <td className="hidden px-3 py-3 align-top text-ink-2 lg:table-cell">
                      <span className="block">{fmtDate(mode === "godkanda" ? i.approved_at : i.sent_at)}</span>
                      <span className="block text-xs text-muted">{mode === "godkanda" ? i.approved_by_name : i.sent_by_name}</span>
                    </td>
                  )}
                  {mode === "skickade" && (
                    <td className="hidden px-3 py-3 align-top tabular-nums text-ink-2 sm:table-cell">
                      <span className="mt-2 inline-block">{i.fortnox_document_number ?? "–"}</span>
                    </td>
                  )}
                  <td className="hidden whitespace-nowrap px-3 py-3 text-right align-top tabular-nums text-ink-2 sm:table-cell">
                    <span className="mt-2 inline-block">{formatHoursBilling(i.hours, locale)}</span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-right align-top tabular-nums sm:px-3">
                    <span className="mt-2 block font-medium">{formatMoney(i.amount, locale)}</span>
                    {mode !== "skickade" && previous[i.id] && (
                      <span className="block">
                        <ChangeVsPrevious amount={i.amount} previous={previous[i.id]} />
                      </span>
                    )}
                    <span className="block text-xs text-muted sm:hidden">{formatHoursBilling(i.hours, locale)}</span>
                  </td>
                  <td className="w-8 py-3 pr-3 text-right align-top text-muted sm:w-10 sm:pr-4">
                    <ArrowRight size={15} className="mt-2 inline transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="flex items-center justify-between gap-4 border-t border-line-strong bg-subtle py-3.5 pl-4 pr-[3.25rem] text-sm sm:pl-5 sm:pr-[4.25rem]">
          <span className="font-medium">{tr("Totalt exkl. moms")}</span>
          <span className="text-base font-medium tabular-nums">{formatMoney(total, locale)}</span>
        </div>
      </div>

      {canSelect && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow-float)] sm:px-5">
          <p className="text-sm text-ink-2">
            {chosen.length ? tr("{n} valda · {amount}", { n: chosen.length, amount: formatMoney(chosen.reduce((s, i) => s + i.amount, 0), locale) }) : tr("Inga valda")}
            {mode === "granska" && chosen.length > approvable.length && (
              <span className="ml-2 text-xs text-alert">{tr("{n} kan inte godkännas", { n: chosen.length - approvable.length })}</span>
            )}
            {mode === "godkanda" && canFortnox && chosen.length > sendable.length && (
              <span className="ml-2 text-xs text-sun-900">{tr("{n} saknar Fortnox kundnummer", { n: chosen.length - sendable.length })}</span>
            )}
          </p>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {mode === "granska" && (
              <button type="button" onClick={approve} disabled={!approvable.length || pending} className={primaryBtn}>
                {pending && busy === "approve" ? <Spinner size={14} /> : <Check size={15} />}
                {approvable.length > 1 ? tr("Godkänn {n}", { n: approvable.length }) : tr("Godkänn")}
              </button>
            )}
            {mode === "godkanda" && (
              <>
                <button
                  type="button"
                  onClick={markSent}
                  disabled={!chosen.length || pending}
                  title={canFortnox ? tr("För fakturor som redan har skapats i Fortnox på annat sätt") : undefined}
                  className={canFortnox ? quietBtn : primaryBtn}
                >
                  {pending && busy === "mark" && <Spinner size={14} />}
                  {tr("Markera som skickade")}
                </button>
                {canFortnox && (
                  <button type="button" onClick={send} disabled={!sendable.length || pending} className={primaryBtn}>
                    {pending && busy === "send" ? <Spinner size={14} /> : <Send size={14} />}
                    {sendable.length > 1 ? tr("Skicka {n} till Fortnox", { n: sendable.length }) : tr("Skicka till Fortnox")}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
