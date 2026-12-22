"use client";

import { useState, useTransition } from "react";
import { Receipt, X } from "lucide-react";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { Segmented } from "@/components/Segmented";
import { Notice } from "@/components/Notice";
import { changePct, formatMoney, type BillingGrouping, type BillingSettings, type InvoiceStatus, type PreviousInvoice } from "@/lib/billing";
import { saveBillingSettings } from "@/lib/actions/billing";
import { FortnoxCustomerField } from "./FortnoxCustomerField";
import { safeAction } from "@/lib/safeAction";

export type ChipTone = "neutral" | "warning" | "error" | "success" | "info";

const CHIP: Record<ChipTone, string> = {
  neutral: "bg-subtle text-ink-2",
  warning: "bg-sun-100 text-sun-900",
  error: "bg-epic-red-bg text-epic-red-fg",
  success: "bg-leaf-100 text-leaf-900",
  info: "bg-primary-soft text-primary",
};

/** Liten etikett: varning, status eller notering. */
export function Chip({ tone = "neutral", children, title }: { tone?: ChipTone; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium ${CHIP[tone]}`}>
      {children}
    </span>
  );
}

const STATUS: Record<InvoiceStatus, { label: string; tone: ChipTone }> = {
  utkast: { label: "Utkast", tone: "neutral" },
  klar: { label: "Godkänd", tone: "info" },
  skickad: { label: "Skickad", tone: "success" },
  betald: { label: "Betald", tone: "success" },
};

export function StatusChip({ status }: { status: InvoiceStatus }) {
  const tr = useT();
  return <Chip tone={STATUS[status].tone}>{tr(STATUS[status].label)}</Chip>;
}

/**
 * Jämförelse mot kundens förra faktura, t.ex. "−42 % mot okt." Stora skillnader (30 % eller mer) markeras,
 * så att det syns om något har fallit bort eller kommit med av misstag.
 */
export function ChangeVsPrevious({ amount, previous, long = false }: { amount: number; previous: PreviousInvoice | null | undefined; long?: boolean }) {
  const tr = useT();
  const locale = useLocale();
  if (!previous) return null;
  const pct = changePct(amount, previous.amount);
  const month = new Date(`${previous.period_end}T12:00`).toLocaleDateString(dateLocale(locale), { month: long ? "long" : "short", ...(long ? { year: "numeric" } : {}) });
  const big = pct !== null && Math.abs(pct) >= 30;
  const sign = pct === null ? "" : pct > 0 ? "+" : pct < 0 ? "−" : "±";
  const text =
    pct === null
      ? tr("{amount} i {month}", { amount: formatMoney(previous.amount, locale), month })
      : long
        ? tr("{sign}{pct} % mot {month} ({amount})", { sign, pct: Math.abs(pct), month, amount: formatMoney(previous.amount, locale) })
        : tr("{sign}{pct} % mot {month}", { sign, pct: Math.abs(pct), month });
  return (
    <span
      className={`whitespace-nowrap text-xs tabular-nums ${big ? "text-sun-900" : "text-muted"}`}
      title={tr("Förra fakturan: {amount}", { amount: formatMoney(previous.amount, locale) })}
    >
      {text}
    </span>
  );
}

const input = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary";

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/**
 * Kundens faktureringsuppgifter i en sidopanel: Fortnox kundnummer, referenser, betalningsvillkor,
 * fakturatext och hur tiden grupperas. Används som standard när ett nytt utkast skapas.
 * Med `draftId` kan ändringarna även läggas på kundens pågående utkast.
 */
export function BillingSettingsPanel({
  projectId,
  name,
  settings,
  draftId,
  fortnoxConnected = false,
  onClose: onCloseProp,
}: {
  projectId: string;
  name: string;
  settings: BillingSettings;
  draftId?: string | null;
  /** Fortnox är kopplat – kundnumret kan sökas och kontrolleras där */
  fortnoxConnected?: boolean;
  onClose: () => void;
}) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [form, setForm] = useState(settings);
  const [applyToDraft, setApplyToDraft] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof BillingSettings>(k: K, v: BillingSettings[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = () =>
    startTransition(async () => {
      const res = await safeAction(saveBillingSettings(projectId, form, draftId && applyToDraft ? draftId : undefined));
      if (res.error) setError(res.error);
      else onClose();
    });

  return (
    <Slideover onClose={onClose} closing={closing} label={tr("Faktureringsuppgifter")} width={480}>
      <header className="flex items-center gap-2 border-b border-line px-6 py-4">
        <Receipt size={16} className="text-muted" />
        <h2 className="font-medium">{tr("Faktureringsuppgifter")}</h2>
        <span className="truncate text-xs text-muted">{name}</span>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </header>
      <form
        className={`flex-1 space-y-6 overflow-y-auto px-6 py-6 ${pending ? "opacity-70" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {error && <Notice tone="error">{error}</Notice>}
        <Field label={tr("Fortnox kundnummer")} htmlFor="bs-fortnox">
          <FortnoxCustomerField
            value={form.fortnox_customer_number ?? ""}
            onChange={(v) => set("fortnox_customer_number", v)}
            // Kundens referens i Fortnox fyller i Er referens om den är tom
            onPick={(c) => setForm((f) => ({ ...f, your_reference: f.your_reference?.trim() ? f.your_reference : c.your_reference }))}
            searchFirst={name}
            connected={fortnoxConnected}
          />
        </Field>
        <Field label={tr("Er referens")} htmlFor="bs-ref">
          <input id="bs-ref" value={form.your_reference ?? ""} onChange={(e) => set("your_reference", e.target.value)} className={input} />
        </Field>
        <Field label={tr("Ordernummer")} htmlFor="bs-order">
          <input id="bs-order" value={form.order_reference ?? ""} onChange={(e) => set("order_reference", e.target.value)} className={input} />
        </Field>
        <Field label={tr("Betalningsvillkor (dagar)")}>
          <Segmented
            label={tr("Betalningsvillkor")}
            value={String(form.payment_terms_days)}
            onChange={(v) => set("payment_terms_days", Number(v))}
            options={[10, 15, 20, 30, 45, 60].map((d) => ({ value: String(d), label: String(d) }))}
            fill
          />
        </Field>
        <Field label={tr("Rader per")}>
          <GroupingChoice value={form.grouping} onChange={(g) => set("grouping", g)} />
        </Field>
        <Field label={tr("Fakturatext")} htmlFor="bs-text">
          <textarea id="bs-text" rows={3} value={form.invoice_text ?? ""} onChange={(e) => set("invoice_text", e.target.value)} className={`${input} resize-y`} />
        </Field>
        {draftId && (
          <label className="flex cursor-pointer items-start gap-2.5 text-sm">
            <input type="checkbox" checked={applyToDraft} onChange={(e) => setApplyToDraft(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-primary)]" />
            <span>{tr("Uppdatera även kundens pågående utkast")}</span>
          </label>
        )}
        <div className="flex justify-end gap-2 border-t border-line pt-5">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
            {tr("Avbryt")}
          </button>
          <button type="submit" disabled={pending} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
            {tr("Spara")}
          </button>
        </div>
      </form>
    </Slideover>
  );
}

const GROUPING_SHORT: Record<BillingGrouping, string> = { project: "Projekt", work_type: "Arbetstyp", person: "Person" };

/** Hur tiden summeras på fakturan: en rad per projekt, per arbetstyp eller per person. Olika timpris hålls alltid isär. */
export function GroupingChoice({ value, onChange, disabled = false }: { value: BillingGrouping; onChange: (g: BillingGrouping) => void; disabled?: boolean }) {
  const tr = useT();
  if (disabled) return <p className="text-sm">{tr(GROUPING_SHORT[value])}</p>;
  return (
    <Segmented
      label={tr("Rader per")}
      value={value}
      onChange={onChange}
      options={(Object.keys(GROUPING_SHORT) as BillingGrouping[]).map((g) => ({ value: g, label: tr(GROUPING_SHORT[g]) }))}
      fill
    />
  );
}
