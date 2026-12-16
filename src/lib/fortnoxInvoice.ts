import { dueDate, type InvoiceDetail } from "@/lib/billing";

/**
 * Gör om en godkänd Hilltop-faktura till en faktura för Fortnox API (POST /3/invoices).
 * Rent – inga anrop – så att det går att testa för sig.
 *
 * - Fakturan skapas som ej bokförd i Fortnox. Där granskas, bokförs och skickas den till kunden som vanligt.
 * - ExternalInvoiceReference1 = Hilltops faktura-id, så att samma faktura aldrig skapas två gånger.
 * - Enhet och betalningsvillkor skickas bara om koden finns i Fortnox (annars avvisas hela fakturan).
 *   Finns inte betalningsvillkoret skickas förfallodagen i stället.
 */

/** Fortnox fältlängder */
const MAX = { description: 255, yourReference: 50, ourReference: 50, orderNumber: 75, remarks: 1024 } as const;

const cut = (s: string | null | undefined, max: number) => {
  const v = (s ?? "").trim();
  return v.length > max ? `${v.slice(0, max - 1)}…` : v;
};

/** Hilltop-enhet → möjliga koder i Fortnox, i den ordning de prövas. */
const UNIT_ALIASES: Record<string, string[]> = {
  h: ["h", "tim", "timmar", "timme", "t"],
  st: ["st", "styck"],
  mån: ["mån", "månad", "man", "mon"],
};

export function fortnoxUnit(unit: string, available: string[]): string | null {
  const codes = new Map(available.map((c) => [c.toLowerCase(), c]));
  for (const alias of UNIT_ALIASES[unit.toLowerCase()] ?? [unit.toLowerCase()]) {
    const hit = codes.get(alias);
    if (hit) return hit;
  }
  return null;
}

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];

/** "december 2026" för en hel månad, annars "1–15 december 2026" eller "28 november – 3 december 2026". */
export function periodText(from: string | null, to: string | null): string | null {
  if (!from || !to) return null;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  if (fy === ty && fm === tm && fd === 1 && td === lastDay) return `${MONTHS[fm - 1]} ${fy}`;
  if (fy === ty && fm === tm) return `${fd}–${td} ${MONTHS[fm - 1]} ${fy}`;
  return `${fd} ${MONTHS[fm - 1]}${fy === ty ? "" : ` ${fy}`} – ${td} ${MONTHS[tm - 1]} ${ty}`;
}

export type FortnoxInvoiceOptions = {
  /** Enhetskoder som finns i Fortnox */
  units: string[];
  /** Betalningsvillkor (koder) som finns i Fortnox */
  terms: string[];
  /** Artikel för tidsrader (valfri) */
  articleNumber: string | null;
  /** Vår referens – kundens projektledare */
  ourReference: string | null;
  /** Fakturadatum om fakturan saknar ett (idag i användarens tidszon) */
  today: string;
};

/** Texten under raderna (Fortnox: Remarks / Övrig information) – sammanfattningen och kundens fasta text. */
export function invoiceRemarks(inv: Pick<InvoiceDetail, "summary_text" | "invoice_text">): string {
  return [inv.summary_text, inv.invoice_text].map((t) => (t ?? "").trim()).filter(Boolean).join("\n\n");
}

export function toFortnoxInvoice(inv: InvoiceDetail, opts: FortnoxInvoiceOptions): Record<string, unknown> {
  if (!inv.fortnox_customer_number) throw new Error("Fortnox kundnummer saknas");
  const invoiceDate = inv.invoice_date ?? opts.today;
  const terms = opts.terms.find((c) => c === String(inv.payment_terms_days)) ?? null;

  const rows: Record<string, unknown>[] = [];
  const period = periodText(inv.period_start, inv.period_end);
  if (period) rows.push({ Description: `Avser ${period}` });

  for (const r of [...inv.rows].sort((a, b) => a.position - b.position)) {
    if (r.unit_price == null) throw new Error("Timpris saknas");
    const unit = fortnoxUnit(r.unit, opts.units);
    rows.push({
      ...(r.kind === "time" && opts.articleNumber ? { ArticleNumber: opts.articleNumber } : {}),
      // Finns inte enheten i Fortnox skrivs den i texten i stället
      Description: cut(unit || !r.unit ? r.description : `${r.description} (${r.unit})`, MAX.description),
      DeliveredQuantity: String(r.quantity),
      Price: r.unit_price,
      VAT: inv.vat_rate,
      ...(unit ? { Unit: unit } : {}),
    });
  }

  const invoice: Record<string, unknown> = {
    CustomerNumber: inv.fortnox_customer_number,
    InvoiceDate: invoiceDate,
    Currency: inv.currency || "SEK",
    VATIncluded: false,
    Language: "SV",
    ExternalInvoiceReference1: inv.id,
    InvoiceRows: rows,
  };
  if (terms) invoice.TermsOfPayment = terms;
  else invoice.DueDate = dueDate(invoiceDate, inv.payment_terms_days);
  if (inv.your_reference) invoice.YourReference = cut(inv.your_reference, MAX.yourReference);
  if (inv.order_reference) invoice.YourOrderNumber = cut(inv.order_reference, MAX.orderNumber);
  if (opts.ourReference) invoice.OurReference = cut(opts.ourReference, MAX.ourReference);
  // Övrig information på fakturan: Claudes sammanfattning av månaden först, sedan kundens fasta fakturatext
  const remarks = invoiceRemarks(inv);
  if (remarks) invoice.Remarks = cut(remarks, MAX.remarks);
  return invoice;
}
