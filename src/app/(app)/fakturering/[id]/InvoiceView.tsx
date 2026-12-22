"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Loader2, Lock, Pencil, Plus, RefreshCw, Send, Settings, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { useLocale, useT } from "@/components/LocaleProvider";
import { ProjectIcon } from "@/components/ProjectIcon";
import { Avatar } from "@/components/AssigneeMenu";
import { Notice } from "@/components/Notice";
import { Spinner } from "@/components/Spinner";
import { DatePicker } from "@/components/DatePicker";
import { dateLocale } from "@/lib/i18n";
import { formatInTz } from "@/lib/timezone";
import { useTimeZone } from "@/components/TimeZoneProvider";
import {
  dueDate,
  formatHoursBilling,
  formatMoney,
  invoiceIssues,
  STATUS_STEP,
  EMPTY_BILLING_SETTINGS,
  fortnoxReady,
  type FortnoxInfo,
  type InvoiceDetail,
  type InvoiceQueue,
  type PreviousInvoice,
  type InvoiceEntry,
  type InvoiceRow,
} from "@/lib/billing";
import {
  addInvoiceRow,
  approveInvoice,
  deleteInvoice,
  deleteInvoiceRow,
  invoiceEntriesAction,
  markInvoicesSent,
  refreshInvoice,
  reopenInvoice,
  setInvoiceHours,
  updateInvoice,
  updateInvoiceRow,
  type InvoicePatch,
} from "@/lib/actions/billing";
import { sendInvoicesToFortnox } from "@/lib/actions/fortnox";
import { invoiceRemarks, periodText } from "@/lib/fortnoxInvoice";
import { Segmented } from "@/components/Segmented";
import { BillingSettingsPanel, ChangeVsPrevious, Chip, GroupingChoice, StatusChip } from "../BillingBits";
import { read } from "@/lib/read";
import { safeAction } from "@/lib/safeAction";

type Run = (action: () => Promise<{ error?: string }>, after?: () => void) => void;

const CARD = "rounded-xl border border-line bg-surface";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-60";
const primaryBtn =
  "inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";

/**
 * En faktura. Som utkast granskar man raderna och tidsunderlaget: pausar tid till en senare faktura,
 * gör tid ej debiterbar, justerar debiterade timmar, lägger till egna rader och fyller i uppgifterna.
 * Godkänd = låst (kan öppnas igen tills den är skickad). Skickad = bara läsning.
 */
export function InvoiceView({
  invoice: inv,
  todayISO,
  fortnox = null,
  queue = null,
  previous = null,
  claude = false,
}: {
  invoice: InvoiceDetail;
  todayISO: string;
  /** Claude skriver sammanfattningen till kunden automatiskt (admininställning) */
  claude?: boolean;
  fortnox?: FortnoxInfo | null;
  /** Förra/nästa faktura i samma steg (utkast att granska eller godkända att skicka) */
  queue?: InvoiceQueue | null;
  /** Kundens förra faktura, för att jämföra beloppet */
  previous?: PreviousInvoice | null;
}) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const router = useRouter();
  const draft = inv.status === "utkast";
  const [view, setView] = useState<"underlag" | "preview">("underlag");
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const canFortnox = inv.can_send && fortnoxReady(fortnox);
  const sending = inv.fortnox_status === "sending";

  const sendToFortnox = () =>
    act("fortnox", async () => {
      const res = await sendInvoicesToFortnox([inv.id]);
      const r = res.results?.[0];
      if (r?.document_number) setSentMessage(tr("Fakturan skapades i Fortnox som faktura {nr}.", { nr: r.document_number }));
      return { error: res.error ?? r?.error };
    });

  const [failed, setFailed] = useState(0);
  // "Ta bort utkast" kräver två klick: första klicket frågar, det andra tar bort
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (!confirmDelete) return;
    const timer = setTimeout(() => setConfirmDelete(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmDelete]);
  const run: Run = (action, after) =>
    startTransition(async () => {
      const res = await safeAction(action());
      setError(res.error ?? null);
      if (!res.error) after?.();
      // Sparades det inte ska fälten visa det som faktiskt gäller, inte det nyss inskrivna
      else setFailed((n) => n + 1);
    });
  const act = (key: string, action: () => Promise<{ error?: string }>, after?: () => void) => {
    setBusy(key);
    run(action, () => {
      after?.();
    });
  };
  const isBusy = (key: string) => pending && busy === key;

  const period = inv.period_end ? new Date(`${inv.period_end}T12:00`).toLocaleDateString(loc, { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase()) : "";
  const backHref = `/fakturering?${new URLSearchParams({ ...(inv.period_end ? { manad: inv.period_end.slice(0, 7) } : {}), ...(STATUS_STEP[inv.status] !== "underlag" ? { steg: STATUS_STEP[inv.status] } : {}) })}`;
  const nextHref = queue?.next ? `/fakturering/${queue.next}` : null;
  const prevHref = queue?.prev ? `/fakturering/${queue.prev}` : null;

  // ← och → bläddrar mellan fakturorna i kön (inte när man skriver i ett fält eller har en panel öppen)
  useEffect(() => {
    if (!queue || settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      // Pilarna hör till valet eller menyn man står i (t.ex. "Rader per"), inte till bläddringen
      if (el?.closest?.('[role="radiogroup"], [role="dialog"], [role="listbox"], [role="menu"], [role="tablist"]')) return;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      if (e.key === "ArrowLeft" && prevHref) router.push(prevHref);
      if (e.key === "ArrowRight" && nextHref) router.push(nextHref);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [queue, settingsOpen, prevHref, nextHref, router]);

  const issues = invoiceIssues(inv);
  const blocking = issues.filter((x) => !x.startsWith("Fortnox"));
  const vat = (inv.amount * inv.vat_rate) / 100;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeft size={14} />
          {tr("Fakturering")}
        </Link>
        {queue && (
          <nav aria-label={draft ? tr("Utkast att granska") : tr("Godkända fakturor")} className="flex items-center gap-1 text-sm text-muted">
            <span className="mr-1 tabular-nums">{tr("{n} av {total}", { n: queue.position, total: queue.total })}</span>
            <QueueLink href={prevHref} label={tr("Föregående (←)")}>
              <ChevronLeft size={16} />
            </QueueLink>
            <QueueLink href={nextHref} label={tr("Nästa (→)")}>
              <ChevronRight size={16} />
            </QueueLink>
          </nav>
        )}
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <ProjectIcon name={inv.project_name} src={inv.icon_url} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate font-display text-[28px] font-medium leading-tight tracking-tight">{inv.project_name}</h1>
              <StatusChip status={inv.status} />
            </div>
            <p className="mt-0.5 text-sm text-muted">
              {period}
              {inv.manager_name ? ` · ${tr("Projektledare {name}", { name: inv.manager_name })}` : ""}
            </p>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {draft && (
            <>
              <button type="button" onClick={() => (confirmDelete ? act("delete", () => deleteInvoice(inv.id, backHref.replace(/&?steg=granska/, ""))) : setConfirmDelete(true))} disabled={pending} className={`${btn} ${confirmDelete ? "border-alert text-alert" : ""}`} aria-label={confirmDelete ? tr("Klicka igen för att ta bort") : tr("Ta bort utkast")} title={tr("Tiden blir fri och dyker upp i underlaget igen.")}>
                <Trash2 size={14} />
                <span className={confirmDelete ? "" : "hidden sm:inline"}>{confirmDelete ? tr("Klicka igen för att ta bort") : tr("Ta bort utkast")}</span>
              </button>
              <button
                type="button"
                onClick={() => act("refresh", () => refreshInvoice(inv.id))}
                disabled={pending}
                className={btn}
                aria-label={tr("Uppdatera underlag")}
                title={tr("Hämtar in ny tid och räknar om raderna med dagens timpriser.")}
              >
                {isBusy("refresh") ? <Spinner size={14} /> : <RefreshCw size={14} />}
                <span className="hidden sm:inline">{tr("Uppdatera underlag")}</span>
              </button>
              {/* Godkänd → direkt till nästa utkast i kön, eller tillbaka till granskningen */}
              <button
                type="button"
                onClick={() => act("approve", () => approveInvoice(inv.id), () => router.push(nextHref ?? backHref))}
                disabled={pending || blocking.length > 0}
                className={primaryBtn}
              >
                {isBusy("approve") ? <Spinner size={14} /> : <Check size={15} />}
                {nextHref ? tr("Godkänn och nästa") : tr("Godkänn faktura")}
              </button>
            </>
          )}
          {inv.status === "klar" && (
            <>
              <button type="button" onClick={() => act("reopen", () => reopenInvoice(inv.id))} disabled={pending} className={btn}>
                {isBusy("reopen") ? <Spinner size={14} /> : <Undo2 size={14} />}
                {tr("Öppna igen")}
              </button>
              {inv.can_send && (
                <button
                  type="button"
                  onClick={() => act("sent", async () => markInvoicesSent([inv.id]), () => nextHref && router.push(nextHref))}
                  disabled={pending || sending}
                  title={canFortnox ? tr("För en faktura som redan har skapats i Fortnox på annat sätt") : undefined}
                  className={canFortnox ? btn : primaryBtn}
                >
                  {isBusy("sent") ? <Spinner size={14} /> : <Check size={15} />}
                  {tr("Markera som skickad")}
                </button>
              )}
              {canFortnox && (
                <button
                  type="button"
                  onClick={sendToFortnox}
                  disabled={pending || sending || !inv.fortnox_customer_number}
                  title={inv.fortnox_customer_number ? undefined : tr("Fortnox kundnummer saknas")}
                  className={primaryBtn}
                >
                  {isBusy("fortnox") || sending ? <Spinner size={14} /> : <Send size={14} />}
                  {sending ? tr("Skickas…") : tr("Skicka till Fortnox")}
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {error && <Notice tone="error">{error}</Notice>}
      {sentMessage && <Notice tone="success">{sentMessage}</Notice>}
      {!error && inv.status === "klar" && inv.fortnox_status === "error" && (
        <Notice tone="error" title={tr("Fakturan kunde inte skickas till Fortnox")}>
          {tr(inv.fortnox_error ?? "Okänt fel")}
        </Notice>
      )}
      {draft && blocking.length > 0 && (
        <Notice tone="warning" title={tr("Kan inte godkännas än")}>
          <ul className="list-disc pl-4">
            {blocking.map((x) => (
              <li key={x}>{x === "Timpris saknas" ? tr("Timpris saknas – sätt timpris på kunden och uppdatera underlaget.") : tr(x)}</li>
            ))}
          </ul>
        </Notice>
      )}

      <div className={`grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px] ${pending ? "opacity-80" : ""}`}>
        <div className="min-w-0 space-y-6">
          <Segmented
            label={tr("Visa")}
            size="sm"
            value={view}
            onChange={setView}
            options={[
              { value: "underlag", label: tr("Underlag") },
              { value: "preview", label: tr("Förhandsvisning") },
            ]}
          />
          {view === "preview" ? (
            <Preview inv={inv} vat={vat} todayISO={todayISO} />
          ) : (
            <>
              <Rows inv={inv} run={run} pending={pending} draft={draft} vat={vat} previous={previous} />
              {(inv.summary_text || (claude && draft && inv.summary_edited !== null)) && <Summary inv={inv} run={run} draft={draft} claude={claude} />}
              <Entries inv={inv} run={run} draft={draft} failed={failed} />
              {draft && inv.held.length > 0 && <Held inv={inv} run={run} />}
            </>
          )}
        </div>
        <aside className="grid content-start gap-6 md:grid-cols-2 xl:grid-cols-1">
          <Details inv={inv} run={run} draft={draft} todayISO={todayISO} onSettings={() => setSettingsOpen(true)} />
          <History inv={inv} />
        </aside>
      </div>

      {settingsOpen && inv.project_id && (
        <BillingSettingsPanel
          projectId={inv.project_id}
          name={inv.project_name}
          settings={inv.settings ?? EMPTY_BILLING_SETTINGS}
          draftId={draft ? inv.id : null}
          fortnoxConnected={fortnoxReady(fortnox)}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

function QueueLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  const cls = "grid size-8 place-items-center rounded-md border border-line bg-surface";
  if (!href)
    return (
      <span aria-disabled className={`${cls} text-disabled-ink`}>
        {children}
      </span>
    );
  return (
    <Link href={href} aria-label={label} title={label} className={`${cls} text-ink-2 hover:bg-subtle hover:text-ink`}>
      {children}
    </Link>
  );
}

/* ───────────────────────── Förhandsvisning ───────────────────────── */

/**
 * Så som fakturan ser ut för kunden: samma uppgifter och rader som skickas till Fortnox
 * (fakturadatum blir dagens datum om det inte är satt). Logga, adress och layout kommer från Fortnox.
 */
function Preview({ inv, vat, todayISO }: { inv: InvoiceDetail; vat: number; todayISO: string }) {
  const tr = useT();
  // Fakturan skickas på svenska – förhandsvisningen visar den så, oavsett appens språk
  const sv = (text: string, vars: Record<string, string | number> = {}) => text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
  const loc = "sv-SE";
  const money = (n: number) => formatMoney(n, "sv");
  const fmt = (iso: string) => new Date(`${iso}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "long", year: "numeric" });
  const date = inv.invoice_date ?? todayISO;
  const qty = (r: InvoiceRow) => `${new Intl.NumberFormat(loc).format(r.quantity)} ${r.unit}`;
  const avser = periodText(inv.period_start, inv.period_end);
  const facts: [string, string | null][] = [
    [sv("Fakturadatum"), fmt(date)],
    [sv("Förfallodatum"), fmt(dueDate(date, inv.payment_terms_days))],
    [sv("Betalningsvillkor"), sv("{n} dagar netto", { n: inv.payment_terms_days })],
    [sv("Kundnummer"), inv.fortnox_customer_number],
    [sv("Er referens"), inv.your_reference],
    [sv("Vår referens"), inv.manager_name],
    [sv("Ordernummer"), inv.order_reference],
  ];
  return (
    <article className={`${CARD} px-5 py-6 sm:px-10 sm:py-10`} aria-label={tr("Förhandsvisning")}>
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="font-display text-2xl font-medium tracking-tight">{sv("Faktura")}</p>
          <p className="mt-1 text-sm text-ink-2">{inv.project_name}</p>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1 text-sm">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right">{v}</dd>
              </div>
            ))}
        </dl>
      </div>

      <table className="mt-8 w-full text-sm sm:mt-10">
        <thead>
          <tr className="border-b border-line-strong text-left text-xs text-muted">
            <th scope="col" className="py-2 pr-3 font-medium">{sv("Beskrivning")}</th>
            <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">{sv("Antal")}</th>
            <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">{sv("À-pris")}</th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">{sv("Belopp")}</th>
          </tr>
        </thead>
        <tbody>
          {avser && (
            <tr>
              <td colSpan={4} className="pb-1 pt-3 text-ink-2">
                {sv("Avser {period}", { period: avser })}
              </td>
            </tr>
          )}
          {inv.rows.map((r) => (
            <tr key={r.id} className="border-b border-line last:border-0">
              <td className="py-2.5 pr-3">
                {r.description}
                <span className="block text-xs text-muted sm:hidden">
                  {qty(r)} × {r.unit_price == null ? "–" : money(r.unit_price)}
                </span>
              </td>
              <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:table-cell">{qty(r)}</td>
              <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:table-cell">{r.unit_price == null ? "–" : money(r.unit_price)}</td>
              <td className="whitespace-nowrap py-2.5 pl-3 text-right tabular-nums">{r.unit_price == null ? "–" : money(r.quantity * r.unit_price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto mt-6 max-w-xs space-y-1.5 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-ink-2">{sv("Summa exkl. moms")}</dt>
          <dd className="tabular-nums">{money(inv.amount)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-ink-2">{sv("Moms {n} %", { n: inv.vat_rate })}</dt>
          <dd className="tabular-nums">{money(vat)}</dd>
        </div>
        <div className="flex justify-between gap-4 border-t border-line-strong pt-2 text-base font-medium">
          <dt>{sv("Att betala")}</dt>
          <dd className="tabular-nums">{money(inv.amount + vat)}</dd>
        </div>
      </dl>

      {invoiceRemarks(inv) && <p className="mt-8 whitespace-pre-line text-sm text-ink-2">{invoiceRemarks(inv)}</p>}
      <p className="mt-10 text-xs text-muted">{tr("Logga, adress och utseende kommer från Fortnox.")}</p>
    </article>
  );
}

/* ───────────────────────── Sammanfattning till kunden ───────────────────────── */

/**
 * "Den här månaden har vi …" – Claude skriver texten av sig själv utifrån tidraderna och skriver om den när
 * underlaget ändras. Ändrar man texten själv blir den kvar som den är. Följer med till Fortnox (Övrig information).
 */
function Summary({ inv, run, draft, claude }: { inv: InvoiceDetail; run: Run; draft: boolean; claude: boolean }) {
  const tr = useT();
  const [text, setText] = useState(inv.summary_text ?? "");
  const [saved, setSaved] = useState(inv.summary_text);
  const [edited, setEdited] = useState(Boolean(inv.summary_edited));
  const [writing, startWriting] = useTransition();
  // Följer med när texten ändras utifrån (ny sidladdning)
  const [seen, setSeen] = useState(inv.summary_text);
  if (seen !== inv.summary_text) {
    setSeen(inv.summary_text);
    setSaved(inv.summary_text);
    setText(inv.summary_text ?? "");
    setEdited(Boolean(inv.summary_edited));
  }

  // Underlaget i kort form – ändras det (tid pausas, timmar justeras, rader läggs till) får Claude skriva om texten
  const basis = `${inv.rows.map((r) => `${r.description}:${r.quantity}`).join("|")}#${inv.entries.map((e) => `${e.id}:${e.invoice_hours ?? e.hours}`).join("|")}`;
  const auto = draft && claude && !edited && inv.summary_edited !== null;
  useEffect(() => {
    if (!auto) return;
    let live = true;
    startWriting(async () => {
      // Texten är en hjälp – går anropet fel ligger fakturan kvar som den är
      const res = await read("ensureInvoiceSummary", inv.id).catch(() => null);
      if (!live || !res || res.edited) return;
      setSaved(res.text);
      setText((cur) => (cur === (saved ?? "") ? (res.text ?? "") : cur));
    });
    return () => {
      live = false;
    };
    // Bara när underlaget ändras – inte vid varje tangenttryck
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, basis, inv.id]);

  const blur = () => {
    const next = text.trim() || null;
    if (next === (saved ?? null)) return;
    if (next) setEdited(true); // Claude ska inte skriva över din text medan den sparas
    // Först när det gått räknas texten som sparad – annars försöker nästa gång du lämnar fältet igen
    run(
      () => updateInvoice(inv.id, { summary_text: next }),
      () => {
        setSaved(next);
        setEdited(Boolean(next));
      },
    );
  };

  return (
    <section className={CARD} aria-labelledby="summary-title">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="summary-title" className="font-medium">{tr("Text till kunden")}</h2>
        {writing && !text ? null : writing ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <Loader2 size={12} className="animate-spin" />
            {tr("Claude skriver…")}
          </span>
        ) : (
          !edited && text && (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Sparkles size={12} />
              {tr("Skriven av Claude")}
            </span>
          )
        )}
      </div>
      <div className="px-4 py-4 sm:px-5">
        {writing && !text ? (
          <p className="inline-flex items-center gap-1.5 text-sm text-muted">
            <Loader2 size={14} className="animate-spin" />
            {tr("Claude skriver…")}
          </p>
        ) : (
          <textarea
            aria-labelledby="summary-title"
            rows={4}
            value={text}
            disabled={!draft}
            onChange={(e) => setText(e.target.value)}
            onBlur={blur}
            className="w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary disabled:border-transparent disabled:bg-transparent disabled:px-0 disabled:text-ink-2"
          />
        )}
      </div>
    </section>
  );
}

/* ───────────────────────── Fakturarader ───────────────────────── */

function Rows({ inv, run, pending, draft, vat, previous }: { inv: InvoiceDetail; run: Run; pending: boolean; draft: boolean; vat: number; previous: PreviousInvoice | null }) {
  const tr = useT();
  const locale = useLocale();
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const money = (n: number) => formatMoney(n, locale);
  const qty = (r: InvoiceRow) => (r.unit === "h" ? formatHoursBilling(r.quantity, locale) : `${new Intl.NumberFormat(dateLocale(locale)).format(r.quantity)} ${r.unit}`);

  return (
    <section className={CARD} aria-labelledby="rows-title">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="rows-title" className="font-medium">{tr("Fakturarader")}</h2>
        {!draft && <Lock size={14} className="text-muted" aria-label={tr("Låst")} />}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="py-2.5 pl-4 pr-3 font-medium sm:pl-5">{tr("Beskrivning")}</th>
              <th scope="col" className="hidden px-3 py-2.5 text-right font-medium sm:table-cell">{tr("Antal")}</th>
              <th scope="col" className="hidden px-3 py-2.5 text-right font-medium sm:table-cell">{tr("À-pris")}</th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">{tr("Belopp")}</th>
              {draft && (
                <th scope="col" className="hidden w-16 py-2.5 pr-3 sm:table-cell sm:pr-4">
                  <span className="sr-only">{tr("Åtgärder")}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {inv.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-muted">
                  {tr("Inga rader")}
                </td>
              </tr>
            )}
            {inv.rows.map((r) =>
              editing === r.id ? (
                <tr key={r.id} className="border-b border-line bg-subtle/50">
                  <td colSpan={5} className="px-4 py-3 sm:px-5">
                    <RowForm
                      busy={pending}
                      initial={r}
                      onCancel={() => setEditing(null)}
                      onSave={(row) => run(() => updateInvoiceRow(inv.id, r.id, row), () => setEditing(null))}
                    />
                  </td>
                </tr>
              ) : (
                <tr key={r.id} className="group border-b border-line last:border-0">
                  <td className="py-2.5 pl-4 pr-3 sm:pl-5">
                    <span className="block">{r.description}</span>
                    <span className="block text-xs text-muted">
                      <span className="sm:hidden">
                        {qty(r)} × {r.unit_price == null ? "–" : money(r.unit_price)}
                        {r.kind === "manual" && " · "}
                      </span>
                      {r.kind === "manual" && tr("Egen rad")}
                    </span>
                    {r.unit_price == null && (
                      <span className="mt-1 inline-block sm:hidden">
                        <Chip tone="error">{tr("Timpris saknas")}</Chip>
                      </span>
                    )}
                    {draft && r.kind === "manual" && (
                      <span className="-ml-1.5 mt-1 flex sm:hidden">
                        <RowActions onEdit={() => setEditing(r.id)} onDelete={() => run(() => deleteInvoiceRow(inv.id, r.id))} name={r.description} />
                      </span>
                    )}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:table-cell">{qty(r)}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-ink-2 sm:table-cell">
                    {r.unit_price == null ? <Chip tone="error">{tr("Timpris saknas")}</Chip> : money(r.unit_price)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right align-top font-medium tabular-nums">{r.unit_price == null ? "–" : money(r.quantity * r.unit_price)}</td>
                  {draft && (
                    <td className="hidden w-16 py-2 pr-3 text-right align-top sm:table-cell sm:pr-4">
                      {r.kind === "manual" && (
                        <RowActions onEdit={() => setEditing(r.id)} onDelete={() => run(() => deleteInvoiceRow(inv.id, r.id))} name={r.description} />
                      )}
                    </td>
                  )}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      {draft && (
        <div className="border-t border-line px-4 py-3 sm:px-5">
          {adding ? (
            <RowForm busy={pending} onCancel={() => setAdding(false)} onSave={(row) => run(() => addInvoiceRow(inv.id, row), () => setAdding(false))} />
          ) : (
            <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-sm text-primary hover:underline">
              <Plus size={14} />
              {tr("Lägg till rad")}
            </button>
          )}
        </div>
      )}
      <dl className="space-y-1.5 border-t border-line-strong bg-subtle px-4 py-4 text-sm sm:px-5">
        <div className="flex justify-between gap-4">
          <dt className="text-ink-2">{tr("Summa exkl. moms")}</dt>
          <dd className="tabular-nums">{money(inv.amount)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-ink-2">{tr("Moms {n} %", { n: inv.vat_rate })}</dt>
          <dd className="tabular-nums">{money(vat)}</dd>
        </div>
        <div className="flex justify-between gap-4 pt-1 text-base font-medium">
          <dt>{tr("Att betala")}</dt>
          <dd className="tabular-nums">{money(inv.amount + vat)}</dd>
        </div>
        {previous && (
          <div className="flex justify-between gap-4 border-t border-line pt-2.5">
            <dt className="text-ink-2">{tr("Förra fakturan")}</dt>
            <dd>
              <Link href={`/fakturering/${previous.id}`} className="hover:underline">
                <ChangeVsPrevious amount={inv.amount} previous={previous} long />
              </Link>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

function RowActions({ onEdit, onDelete, name }: { onEdit: () => void; onDelete: () => void; name: string }) {
  const tr = useT();
  return (
    <span className="inline-flex">
      <button type="button" onClick={onEdit} aria-label={tr("Ändra {name}", { name })} title={tr("Ändra")} className="grid size-7 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink">
        <Pencil size={14} />
      </button>
      <button type="button" onClick={onDelete} aria-label={tr("Ta bort {name}", { name })} title={tr("Ta bort")} className="grid size-7 place-items-center rounded-md text-muted hover:bg-subtle hover:text-alert">
        <Trash2 size={14} />
      </button>
    </span>
  );
}

/** Egen rad: text, antal, enhet och pris. Negativt pris = rabatt. */
function RowForm({ initial, busy, onSave, onCancel }: { initial?: InvoiceRow; busy: boolean; onSave: (row: { description: string; quantity: number; unit: string; unit_price: number }) => void; onCancel: () => void }) {
  const tr = useT();
  const [description, setDescription] = useState(initial?.description ?? "");
  const [quantity, setQuantity] = useState(initial ? String(initial.quantity).replace(".", ",") : "1");
  const [unit, setUnit] = useState(initial?.unit ?? "st");
  const [price, setPrice] = useState(initial?.unit_price != null ? String(initial.unit_price).replace(".", ",") : "");
  const n = (s: string) => Number(s.trim().replace(/\s/g, "").replace(",", "."));
  const valid = description.trim() && Number.isFinite(n(quantity)) && quantity.trim() && Number.isFinite(n(price)) && price.trim();
  const field = "rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-primary";
  return (
    <form
      className="grid grid-cols-[1fr_5rem_4.5rem] gap-2 sm:grid-cols-[1fr_5rem_4.5rem_7.5rem_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy) onSave({ description, quantity: n(quantity), unit, unit_price: n(price) });
      }}
    >
      <input autoFocus value={description} onChange={(e) => setDescription(e.target.value)} placeholder={tr("t.ex. Fast pris – underhåll december")} aria-label={tr("Beskrivning")} className={`${field} col-span-3 sm:col-span-1`} />
      <input value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" aria-label={tr("Antal")} className={`${field} text-right tabular-nums`} />
      <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={tr("Enhet")} className={field}>
        {["st", "h", "mån"].map((u) => (
          <option key={u} value={u}>
            {tr(u)}
          </option>
        ))}
      </select>
      <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder={tr("À-pris")} aria-label={tr("À-pris i kr")} className={`${field} text-right tabular-nums`} />
      <span className="col-span-3 flex justify-end gap-1 sm:col-span-1">
        <button type="button" onClick={onCancel} aria-label={tr("Avbryt")} title={tr("Avbryt")} className="grid size-8 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink">
          <X size={15} />
        </button>
        <button type="submit" disabled={!valid || busy} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
          {tr("Spara")}
        </button>
      </span>
    </form>
  );
}

/* ───────────────────────── Tidsunderlag ───────────────────────── */

function Entries({ inv, run, draft, failed }: { inv: InvoiceDetail; run: Run; draft: boolean; failed: number }) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const chosen = inv.entries.filter((e) => selected.has(e.id));
  const worked = inv.entries.reduce((s, e) => s + e.hours, 0);
  const billed = inv.entries.reduce((s, e) => s + (e.invoice_hours ?? e.hours), 0);
  const hours = (h: number) => formatHoursBilling(h, locale);
  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allOn = inv.entries.length > 0 && chosen.length === inv.entries.length;
  const bulk = (action: "hold" | "nonbillable") => run(() => invoiceEntriesAction(inv.id, chosen.map((e) => e.id), action), () => setSelected(new Set()));

  return (
    <section className={CARD} aria-labelledby="entries-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="entries-title" className="font-medium">{tr("Tidsunderlag")}</h2>
        <p className="text-xs text-muted">
          {tr("{n} poster · {worked} arbetat", { n: inv.entries.length, worked: hours(worked) })}
          {Math.abs(billed - worked) > 0.001 && <> · <span className="font-medium text-ink-2">{tr("{billed} debiteras", { billed: hours(billed) })}</span></>}
        </p>
      </div>
      {inv.entries.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted">{tr("Ingen tid på fakturan.")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                {draft && (
                  <th scope="col" className="w-10 py-2.5 pl-4 pr-0 sm:pl-5">
                    <input type="checkbox" aria-label={tr("Välj alla")} checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(inv.entries.map((e) => e.id)))} className="size-4 accent-[var(--color-primary)]" />
                  </th>
                )}
                <th scope="col" className={`hidden py-2.5 font-medium sm:table-cell ${draft ? "px-3" : "pl-4 pr-3 sm:pl-5"}`}>{tr("Datum")}</th>
                <th scope="col" className={`py-2.5 font-medium ${draft ? "px-3" : "pl-4 pr-3 sm:px-3"}`}>{tr("Vad")}</th>
                <th scope="col" className="hidden px-3 py-2.5 font-medium md:table-cell">{tr("Person")}</th>
                <th scope="col" className="hidden px-3 py-2.5 text-right font-medium sm:table-cell">{tr("Arbetat")}</th>
                <th scope="col" className="py-2.5 pl-3 pr-4 text-right font-medium sm:pr-5">{tr("Debiteras")}</th>
              </tr>
            </thead>
            <tbody>
              {inv.entries.map((e) => (
                <tr key={e.id} className={`border-b border-line last:border-0 ${selected.has(e.id) ? "bg-primary-soft/60" : ""}`}>
                  {draft && (
                    <td className="w-10 py-2.5 pl-4 pr-0 align-top sm:pl-5">
                      <input type="checkbox" checked={selected.has(e.id)} onChange={() => toggle(e.id)} aria-label={tr("Välj tid {date}", { date: e.date })} className="mt-0.5 size-4 accent-[var(--color-primary)]" />
                    </td>
                  )}
                  <td className={`hidden whitespace-nowrap py-2.5 align-top tabular-nums text-ink-2 sm:table-cell ${draft ? "px-3" : "pl-4 pr-3 sm:pl-5"}`}>
                    {new Date(`${e.date}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short" })}
                  </td>
                  <td className={`py-2.5 align-top sm:min-w-[12rem] ${draft ? "px-3" : "pl-4 pr-3 sm:px-3"}`}>
                    <EntryWhat e={e} date={new Date(`${e.date}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short" })} worked={e.invoice_hours != null ? hours(e.hours) : null} />
                  </td>
                  <td className="hidden px-3 py-2.5 align-top md:table-cell">
                    <span className="inline-flex items-center gap-2 whitespace-nowrap text-ink-2">
                      <Avatar name={e.person} src={e.avatar_url} />
                      {e.person}
                    </span>
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-right align-top tabular-nums text-ink-2 sm:table-cell">{hours(e.hours)}</td>
                  <td className="py-1.5 pl-3 pr-4 text-right align-top sm:pr-5">
                    {draft ? (
                      <InvoiceHours key={`${e.id}-${e.invoice_hours ?? "x"}-${failed}`} entry={e} onSave={(h) => run(() => setInvoiceHours(inv.id, e.id, h))} />
                    ) : (
                      <span className={`inline-block pt-1 tabular-nums ${e.invoice_hours != null ? "font-medium" : ""}`}>{hours(e.invoice_hours ?? e.hours)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {draft && chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-subtle px-4 py-3 sm:px-5">
          <span className="mr-auto text-sm text-ink-2">{tr("{n} valda · {h}", { n: chosen.length, h: hours(chosen.reduce((s, e) => s + e.hours, 0)) })}</span>
          <button type="button" onClick={() => bulk("hold")} className={btn} title={tr("Tiden tas bort från fakturan och väntar till en senare faktura.")}>
            {tr("Vänta till senare faktura")}
          </button>
          <button type="button" onClick={() => bulk("nonbillable")} className={btn} title={tr("Tiden tas bort från fakturan och faktureras aldrig.")}>
            {tr("Gör ej debiterbar")}
          </button>
        </div>
      )}
    </section>
  );
}

/** Vad tiden gällde. I mobil kommer datum (och arbetad tid, om den justerats) med här i stället för i egna kolumner. */
function EntryWhat({ e, date, worked }: { e: InvoiceEntry; date?: string; worked?: string | null }) {
  const tr = useT();
  const title = e.task_key ? `${e.task_key} ${e.task_title ?? ""}` : (e.description ?? e.task_title ?? tr("Ingen beskrivning"));
  const meta = [e.subproject, e.work_type].filter(Boolean).join(" · ");
  return (
    <>
      <span className="block">{title}</span>
      {e.task_key && e.description && <span className="block text-xs text-ink-2">{e.description}</span>}
      <span className="block text-xs text-muted">
        {date && <span className="sm:hidden">{date} · </span>}
        {meta}
        <span className="md:hidden">{meta && e.person ? " · " : ""}{e.person}</span>
        {worked && <span className="sm:hidden"> · {tr("{h} arbetat", { h: worked })}</span>}
      </span>
      {e.rate == null && (
        <span className="mt-1 inline-block">
          <Chip tone="error">{tr("Timpris saknas")}</Chip>
        </span>
      )}
    </>
  );
}

/** Debiterade timmar. Tomt eller samma som arbetat = ingen justering. */
function InvoiceHours({ entry, onSave }: { entry: InvoiceEntry; onSave: (hours: number | null) => void }) {
  const tr = useT();
  const shown = entry.invoice_hours ?? entry.hours;
  const [text, setText] = useState(String(shown).replace(".", ","));
  const adjusted = entry.invoice_hours != null;
  const save = () => {
    const clean = text.trim().replace(",", ".");
    const next = clean === "" ? null : Number(clean);
    if (next !== null && (Number.isNaN(next) || next < 0 || next > 24)) {
      setText(String(shown).replace(".", ","));
      return;
    }
    const value = next === null || next === entry.hours ? null : Math.round(next * 4) / 4;
    if (value === entry.invoice_hours) {
      setText(String(value ?? entry.hours).replace(".", ","));
      return;
    }
    onSave(value);
  };
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      {adjusted && (
        <button
          type="button"
          onClick={() => onSave(null)}
          title={tr("Återställ till arbetad tid")}
          aria-label={tr("Återställ till arbetad tid")}
          className="grid size-6 place-items-center rounded text-muted hover:bg-subtle hover:text-ink"
        >
          <Undo2 size={12} />
        </button>
      )}
      <input
        value={text}
        onChange={(ev) => setText(ev.target.value)}
        onBlur={save}
        onKeyDown={(ev) => ev.key === "Enter" && ev.currentTarget.blur()}
        inputMode="decimal"
        aria-label={tr("Debiterade timmar")}
        className={`w-16 rounded-md border px-2 py-1 text-right text-sm tabular-nums outline-none focus:border-primary ${
          adjusted ? "border-sun-700/60 bg-sun-100 font-medium" : "border-line bg-surface"
        }`}
      />
    </span>
  );
}

/** Pausad tid hos kunden – kan tas med på den här fakturan igen. */
function Held({ inv, run }: { inv: InvoiceDetail; run: Run }) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  return (
    <section className={CARD} aria-labelledby="held-title">
      <div className="flex items-baseline justify-between gap-4 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="held-title" className="font-medium">{tr("Väntar till senare faktura")}</h2>
        <button type="button" onClick={() => run(() => invoiceEntriesAction(inv.id, inv.held.map((e) => e.id), "include"))} className="text-sm text-primary hover:underline">
          {tr("Ta med allt")}
        </button>
      </div>
      <ul className="divide-y divide-line">
        {inv.held.map((e) => (
          <li key={e.id} className="flex items-start gap-3 px-4 py-2.5 text-sm sm:px-5">
            <span className="hidden w-14 shrink-0 tabular-nums text-ink-2 sm:block">{new Date(`${e.date}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short" })}</span>
            <span className="min-w-0 flex-1">
              <EntryWhat e={e} date={new Date(`${e.date}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short" })} />
            </span>
            <span className="shrink-0 tabular-nums text-ink-2">{formatHoursBilling(e.hours, locale)}</span>
            <button type="button" onClick={() => run(() => invoiceEntriesAction(inv.id, [e.id], "include"))} className="shrink-0 rounded-md px-2 py-0.5 text-sm text-primary hover:bg-subtle">
              {tr("Ta med")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────────────────── Uppgifter och historik ───────────────────────── */

function Details({ inv, run, draft, todayISO, onSettings }: { inv: InvoiceDetail; run: Run; draft: boolean; todayISO: string; onSettings: () => void }) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  const save = (patch: InvoicePatch) => run(() => updateInvoice(inv.id, patch));
  const fmt = (iso: string) => new Date(`${iso}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" });
  const label = "mb-1 block text-xs text-muted";
  const field = "w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary disabled:bg-subtle disabled:text-ink-2";

  return (
    <section className={CARD} aria-labelledby="details-title">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="details-title" className="font-medium">{tr("Uppgifter")}</h2>
        <button type="button" onClick={onSettings} aria-label={tr("Kundens faktureringsuppgifter")} title={tr("Kundens faktureringsuppgifter")} className="grid size-7 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink">
          <Settings size={15} />
        </button>
      </div>
      <div className="space-y-4 px-4 py-4 sm:px-5">
        <div>
          <span className={label}>{tr("Fortnox kundnummer")}</span>
          {inv.fortnox_customer_number ? (
            <span className="text-sm tabular-nums">{inv.fortnox_customer_number}</span>
          ) : (
            <button type="button" onClick={onSettings} className="text-left">
              <Chip tone="warning">{tr("Saknas – lägg till")}</Chip>
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className={label}>{tr("Fakturadatum")}</span>
            {draft ? (
              inv.invoice_date ? (
                <DatePicker label={tr("Fakturadatum")} value={inv.invoice_date} todayISO={todayISO} onChange={(d) => save({ invoice_date: d })} />
              ) : (
                <button type="button" onClick={() => save({ invoice_date: todayISO })} className="text-left text-sm text-muted hover:text-ink" title={tr("Sätts automatiskt till dagens datum när fakturan godkänns.")}>
                  {tr("Vid godkännande")}
                </button>
              )
            ) : (
              <span className="text-sm">{inv.invoice_date ? fmt(inv.invoice_date) : "–"}</span>
            )}
          </div>
          <div>
            <span className={label}>{tr("Förfaller")}</span>
            <span className="block pt-1 text-sm">{inv.invoice_date ? fmt(dueDate(inv.invoice_date, inv.payment_terms_days)) : tr("{n} dagar", { n: inv.payment_terms_days })}</span>
          </div>
        </div>
        <label className="block">
          <span className={label}>{tr("Betalningsvillkor")}</span>
          <select value={inv.payment_terms_days} disabled={!draft} onChange={(e) => save({ payment_terms_days: Number(e.target.value) })} className={field}>
            {[...new Set([10, 15, 20, 30, 45, 60, inv.payment_terms_days])].sort((a, b) => a - b).map((d) => (
              <option key={d} value={d}>
                {tr("{n} dagar netto", { n: d })}
              </option>
            ))}
          </select>
        </label>
        <TextField label={tr("Er referens")} value={inv.your_reference} disabled={!draft} onSave={(v) => save({ your_reference: v })} />
        <TextField label={tr("Ordernummer")} value={inv.order_reference} disabled={!draft} onSave={(v) => save({ order_reference: v })} />
        <TextField label={tr("Fakturatext")} value={inv.invoice_text} disabled={!draft} multiline onSave={(v) => save({ invoice_text: v })} />
        <div>
          <span className={label}>{tr("Rader per")}</span>
          <GroupingChoice value={inv.grouping} disabled={!draft} onChange={(g) => save({ grouping: g })} />
        </div>
      </div>
    </section>
  );
}

/** Textfält som sparas när man lämnar det. */
function TextField({ label, value, disabled, multiline = false, onSave }: { label: string; value: string | null; disabled: boolean; multiline?: boolean; onSave: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? "");
  // Följer med när värdet ändras utifrån (t.ex. "Uppdatera underlag" eller en sparning som inte gick igenom)
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value ?? "");
  }
  const cls = "w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary disabled:bg-subtle disabled:text-ink-2";
  const blur = () => {
    const next = text.trim() || null;
    if (next !== (value ?? null)) onSave(next);
  };
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-muted">{label}</span>
      {multiline ? (
        <textarea rows={3} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onBlur={blur} className={`${cls} resize-y`} />
      ) : (
        <input value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onBlur={blur} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className={cls} />
      )}
    </label>
  );
}

function History({ inv }: { inv: InvoiceDetail }) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  const tz = useTimeZone();
  const when = (iso: string) => formatInTz(iso, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, loc);
  const items = [
    { label: tr("Skapad"), at: inv.created_at, by: null as string | null },
    ...(inv.approved_at ? [{ label: tr("Godkänd"), at: inv.approved_at, by: inv.approved_by_name }] : []),
    ...(inv.sent_at ? [{ label: tr("Skickad"), at: inv.sent_at, by: inv.sent_by_name }] : []),
  ];
  return (
    <section className={CARD} aria-labelledby="history-title">
      <h2 id="history-title" className="border-b border-line px-4 py-3 font-medium sm:px-5">
        {tr("Historik")}
      </h2>
      <ol className="space-y-3 px-4 py-4 text-sm sm:px-5">
        {items.map((x) => (
          <li key={x.label} className="flex justify-between gap-3">
            <span className="text-ink-2">{x.label}</span>
            <span className="text-right text-muted">
              {when(x.at)}
              {x.by && <span className="block text-xs">{x.by}</span>}
            </span>
          </li>
        ))}
        {inv.fortnox_document_number && (
          <li className="flex justify-between gap-3">
            <span className="text-ink-2">{tr("Fortnox nr")}</span>
            <span className="tabular-nums text-muted">{inv.fortnox_document_number}</span>
          </li>
        )}
      </ol>
    </section>
  );
}
