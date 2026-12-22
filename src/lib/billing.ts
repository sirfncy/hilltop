/** Rent hjälpfunktioner för fakturering – inga server-only imports, så de går att använda i klientkomponenter. */
import { dateLocale, type Locale } from "@/lib/i18n";

export type BillableProject = {
  billable: boolean;
  hourly_rate: number | null;
  /** non_billable kommer från databasen och stämmer även när timpriserna är dolda för användaren */
  subprojects: { id: string; hourly_rate: number | null; non_billable?: boolean | null }[];
};

/** "Ej deb." visas när tiden aldrig faktureras: projektet är inte debiterbart, eller (del)projektets timpris är satt till exakt 0 kr. */
export function isNonBillable(project: BillableProject | undefined, subprojectId: string | null): boolean {
  if (!project) return false;
  if (!project.billable) return true;
  const sub = subprojectId ? project.subprojects.find((s) => s.id === subprojectId) : null;
  if (sub?.non_billable != null) return sub.non_billable;
  const rate = sub?.hourly_rate ?? project.hourly_rate;
  return rate === 0;
}

/* ---------- Fakturering ---------- */

/** Standard: tid före december 2026 räknas som fakturerad i Severa. Admin kan ändra det under Fakturering. */
export const DEFAULT_BILLING_START = "2026-12-01";

export type InvoiceStatus = "utkast" | "klar" | "skickad" | "betald";

/** Hur tiden summeras till rader på fakturan. Rader med olika timpris hålls alltid isär. */
export type BillingGrouping = "project" | "work_type" | "person";

/** Stegen i faktureringen, i ordning. Nyckeln står i adressen (?steg=). */
export const BILLING_STEPS = ["underlag", "granska", "godkanda", "skickade"] as const;
export type BillingStep = (typeof BILLING_STEPS)[number];

export const STATUS_STEP: Record<InvoiceStatus, BillingStep> = { utkast: "granska", klar: "godkanda", skickad: "skickade", betald: "skickade" };

/** Steg 1: en kund med det som är redo att faktureras. */
export type BillingCustomer = {
  project_id: string;
  name: string;
  code: string | null;
  icon_url: string | null;
  manager: { id: string; name: string | null; avatar_url: string | null } | null;
  ready_hours: number;
  ready_amount: number;
  /** Timmar utan timpris (varken på delprojektet eller kunden) */
  missing_rate_hours: number;
  /** Pausad tid som väntar på en senare faktura */
  held_hours: number;
  /** Tidsförslag som personen inte har godkänt än – räknas inte med förrän de godkänns */
  pending_hours: number;
  /** Äldsta datum bland tiden som är redo */
  oldest_date: string | null;
  /** Kunden har redan ett utkast */
  draft_id: string | null;
  fortnox_customer_number: string | null;
  /** Kundens faktureringsuppgifter (standard för nya fakturor) */
  settings: BillingSettings;
};

export type InvoiceSummary = {
  id: string;
  project_id: string | null;
  project_name: string;
  code: string | null;
  icon_url: string | null;
  manager_name: string | null;
  status: InvoiceStatus;
  period_start: string | null;
  period_end: string | null;
  /** Summa exkl. moms */
  amount: number;
  hours: number;
  row_count: number;
  /** Någon rad saknar timpris – kan inte godkännas */
  missing_price: boolean;
  invoice_date: string | null;
  fortnox_customer_number: string | null;
  fortnox_document_number: string | null;
  /** Skickas till Fortnox just nu, skickad dit, eller misslyckades (fortnox_error) */
  fortnox_status: "sending" | "sent" | "error" | null;
  fortnox_error: string | null;
  approved_at: string | null;
  approved_by_name: string | null;
  sent_at: string | null;
  sent_by_name: string | null;
  created_at: string;
};

export type InvoiceRow = {
  id: string;
  kind: "time" | "manual";
  position: number;
  description: string;
  quantity: number;
  unit: string;
  /** null = timpris saknas */
  unit_price: number | null;
};

export type InvoiceEntry = {
  id: string;
  date: string;
  hours: number;
  /** Debiterade timmar om de skiljer sig från de arbetade (null = samma) */
  invoice_hours: number | null;
  description: string | null;
  person: string | null;
  avatar_url: string | null;
  task_key: string | null;
  task_title: string | null;
  subproject: string | null;
  work_type: string | null;
  /** Timpris som gäller för posten (null = saknas) */
  rate: number | null;
};

export const EMPTY_BILLING_SETTINGS: BillingSettings = {
  fortnox_customer_number: null,
  your_reference: null,
  order_reference: null,
  payment_terms_days: 30,
  invoice_text: null,
  grouping: "work_type",
};

export type BillingSettings = {
  fortnox_customer_number: string | null;
  your_reference: string | null;
  order_reference: string | null;
  payment_terms_days: number;
  invoice_text: string | null;
  grouping: BillingGrouping;
};

export type InvoiceDetail = InvoiceSummary & {
  /** Sammanfattning av månadens arbete till kunden – skrivs av Claude, kan ändras fritt */
  summary_text: string | null;
  /** En människa har ändrat sammanfattningen – Claude skriver inte över den. null = kolumnerna finns inte än i databasen */
  summary_edited: boolean | null;
  your_reference: string | null;
  order_reference: string | null;
  invoice_text: string | null;
  grouping: BillingGrouping;
  payment_terms_days: number;
  vat_rate: number;
  currency: string;
  rows: InvoiceRow[];
  entries: InvoiceEntry[];
  /** Pausad tid hos kunden (t.o.m. periodens slut) som kan tas med igen */
  held: InvoiceEntry[];
  settings: BillingSettings | null;
  /** Admin – får skicka */
  can_send: boolean;
};

/** Fortnox-kopplingen som den visas under Fakturering (utan nycklar). */
export type FortnoxInfo = {
  /** Nycklarna för Fortnox finns på servern */
  configured: boolean;
  connected: boolean;
  company_name: string | null;
  organization_number: string | null;
  connected_at: string | null;
  connected_by_name: string | null;
  /** Fortnox godtar inte längre kopplingen – admin behöver koppla igen */
  needs_reconnect: boolean;
  /** Artikel i Fortnox för tidsrader */
  article_number: string | null;
};

/** Går det att skicka till Fortnox just nu? */
export const fortnoxReady = (f: FortnoxInfo | null | undefined) => Boolean(f?.configured && f.connected && !f.needs_reconnect);

/** Saker som behöver ordnas innan fakturan kan godkännas eller skickas. */
export function invoiceIssues(i: Pick<InvoiceSummary, "missing_price" | "row_count" | "amount" | "fortnox_customer_number">): string[] {
  const out: string[] = [];
  if (!i.row_count) out.push("Fakturan har inga rader");
  if (i.missing_price) out.push("Timpris saknas");
  if (i.row_count && !i.missing_price && i.amount <= 0) out.push("Beloppet är 0 kr");
  if (!i.fortnox_customer_number) out.push("Fortnox-nr saknas");
  return out;
}

/** Fakturans förfallodag (fakturadatum + betalningsvillkor). */
export function dueDate(invoiceDate: string, days: number): string {
  const d = new Date(`${invoiceDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Månad "YYYY-MM" → första och sista dagen. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** Månaden före den som `today` (YYYY-MM-DD) ligger i – standard för en faktureringsomgång. */
export function previousMonth(today: string): string {
  return shiftMonth(today.slice(0, 7), -1);
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Belopp i kronor: heltal visas utan decimaler, annars med två (öre). */
export function formatMoney(n: number, locale: Locale): string {
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  return new Intl.NumberFormat(dateLocale(locale), {
    style: "currency",
    currency: "SEK",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(whole ? Math.round(n) : n);
}

/** Timmar med decimalkomma: 7,5 h. Noll visas som 0 h. */
export function formatHoursBilling(h: number, locale: Locale): string {
  const v = Math.round(h * 100) / 100;
  return `${new Intl.NumberFormat(dateLocale(locale), { maximumFractionDigits: 2 }).format(v)} h`;
}

/** Kundens förra faktura (godkänd eller skickad, för en tidigare period) – för att jämföra beloppet. */
export type PreviousInvoice = { id: string; amount: number; period_end: string };

/** För varje faktura: samma kunds senaste faktura för en tidigare period. */
/** Det lilla som behövs om varje faktura för kön och jämförelsen (ingen rad- eller tiddata). */
export type InvoiceIndexItem = Pick<InvoiceSummary, "id" | "project_id" | "project_name" | "status" | "amount" | "period_start" | "period_end">;

export function previousInvoices(invoices: InvoiceIndexItem[]): Map<string, PreviousInvoice> {
  // Kundens godkända/skickade fakturor, sorterade på period – sedan letas den senaste före varje faktura upp
  const done = new Map<string, InvoiceIndexItem[]>();
  for (const p of invoices) {
    if (p.status === "utkast" || !p.period_end || !p.project_id) continue;
    const list = done.get(p.project_id) ?? [];
    list.push(p);
    done.set(p.project_id, list);
  }
  for (const list of done.values()) list.sort((a, b) => a.period_end!.localeCompare(b.period_end!));
  const out = new Map<string, PreviousInvoice>();
  for (const inv of invoices) {
    if (!inv.project_id || !inv.period_start) continue;
    const list = done.get(inv.project_id);
    if (!list) continue;
    for (let k = list.length - 1; k >= 0; k--) {
      const p = list[k];
      if (p.id !== inv.id && p.period_end! < inv.period_start) {
        out.set(inv.id, { id: p.id, amount: p.amount, period_end: p.period_end! });
        break;
      }
    }
  }
  return out;
}

/** Förändring i procent mot förra fakturan (null om det inte går att jämföra). */
export function changePct(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

/** Var fakturan ligger i sin kö (utkast att granska eller godkända att skicka), i samma ordning som listan. */
export type InvoiceQueue = { position: number; total: number; prev: string | null; next: string | null };

export function invoiceQueue(invoices: InvoiceIndexItem[], current: Pick<InvoiceSummary, "id" | "status">): InvoiceQueue | null {
  if (current.status !== "utkast" && current.status !== "klar") return null;
  const queue = invoices.filter((i) => i.status === current.status).sort((a, b) => a.project_name.localeCompare(b.project_name, "sv"));
  const at = queue.findIndex((i) => i.id === current.id);
  if (at < 0 || queue.length < 2) return null;
  return { position: at + 1, total: queue.length, prev: queue[at - 1]?.id ?? null, next: queue[at + 1]?.id ?? null };
}
