"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getT } from "@/lib/locale";
import { isMonth, monthRange, type BillingGrouping, type BillingSettings } from "@/lib/billing";
import { ensureInvoiceSummaryFor, type SummaryState } from "@/lib/invoiceSummary";

/*
 * Fakturering. Allt som ändrar status eller vilken tid som ligger på en faktura görs av
 * databasfunktioner (invoice_*) som själva kontrollerar att du är admin eller kundens projektledare.
 */

type Result = { error?: string };

const DEMO_ERROR = "Demoläge – inget sparas. Koppla Supabase för att skapa på riktigt.";
const GROUPINGS: BillingGrouping[] = ["project", "work_type", "person"];
const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Felmeddelanden från databasfunktionerna är skrivna för användaren – de visas (översatta) som de är. */
const KNOWN_ERRORS = [
  "Du kan bara fakturera kunder där du är projektledare",
  "Ogiltig period",
  "Fakturan finns inte",
  "Bara utkast kan uppdateras",
  "Fakturan är godkänd – öppna den igen för att ändra",
  "Okänd åtgärd",
  "Tiden ligger inte på ett utkast du kan ändra",
  "Ange timmar i kvartar mellan 0 och 24",
  "Bara utkast kan tas bort",
  "Fakturan är redan godkänd",
  "Fakturan har inga rader",
  "Timpris saknas på en eller flera rader",
  "Fakturans belopp måste vara större än 0 kr",
  "Bara godkända fakturor som inte är skickade kan öppnas igen",
  "Kunden har redan ett utkast – godkänn eller ta bort det först",
  "Bara admin kan skicka fakturor",
  "Fakturan skickas till Fortnox just nu",
];

async function client() {
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) throw new Error("Inte inloggad");
  return { supabase, user: auth.user };
}

async function fail(error: { message: string; code?: string } | null, fallback: string): Promise<Result> {
  const tr = await getT();
  if (!error) return {};
  console.error("billing:", error.message);
  const known = KNOWN_ERRORS.find((m) => error.message.includes(m));
  if (known) return { error: tr(known) };
  if (error.code === "42501") return { error: tr("Du har inte behörighet att ändra den här fakturan.") };
  return { error: tr(fallback) };
}

function refresh(invoiceId?: string) {
  revalidatePath("/fakturering");
  if (invoiceId) revalidatePath(`/fakturering/${invoiceId}`);
}

/** Steg 1 → 2: skapar ett utkast per vald kund för månaden. Finns redan ett utkast används det. */
export async function createInvoices(projectIds: string[], month: string): Promise<Result & { ids?: string[] }> {
  const tr = await getT();
  if (!projectIds.length) return { error: tr("Välj minst en kund.") };
  if (!isMonth(month)) return { error: tr("Ogiltig period") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { from, to } = monthRange(month);
  const ids: string[] = [];
  for (const id of projectIds) {
    const { data, error } = await supabase.rpc("invoice_create", { p_project: id, p_from: from, p_to: to });
    if (error) {
      refresh();
      return { ...(await fail(error, "Utkastet kunde inte skapas.")), ids };
    }
    ids.push(data as string);
  }
  refresh();
  return { ids };
}

/** Hämtar in ny tid och räknar om raderna med dagens timpriser. */
export async function refreshInvoice(invoiceId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { error } = await supabase.rpc("invoice_refresh", { p_invoice: invoiceId });
  refresh(invoiceId);
  return fail(error, "Underlaget kunde inte uppdateras.");
}

/** Pausa (vänta till senare), gör ej debiterbar, eller ta med pausad tid igen. */
export async function invoiceEntriesAction(invoiceId: string, entryIds: string[], action: "hold" | "nonbillable" | "include"): Promise<Result> {
  const tr = await getT();
  if (!entryIds.length) return {};
  if (!["hold", "nonbillable", "include"].includes(action)) return { error: tr("Okänd åtgärd") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { error } = await supabase.rpc("invoice_entries_action", { p_invoice: invoiceId, p_entries: entryIds, p_action: action });
  refresh(invoiceId);
  return fail(error, "Tiden kunde inte ändras.");
}

/** Debiterade timmar för en tidpost (null = samma som arbetat). Den anställdas egen tid ändras inte. */
export async function setInvoiceHours(invoiceId: string, entryId: string, hours: number | null): Promise<Result> {
  const tr = await getT();
  if (hours != null && (!Number.isFinite(hours) || hours < 0 || hours > 24)) return { error: tr("Ange timmar i kvartar mellan 0 och 24") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const rounded = hours == null ? null : Math.round(hours * 4) / 4;
  const { error } = await supabase.rpc("invoice_set_hours", { p_entry: entryId, p_hours: rounded });
  refresh(invoiceId);
  return fail(error, "Timmarna kunde inte sparas.");
}

export type InvoicePatch = Partial<{
  invoice_date: string | null;
  payment_terms_days: number;
  your_reference: string | null;
  order_reference: string | null;
  invoice_text: string | null;
  /** Sammanfattningen till kunden – ändras den av en människa skriver Claude inte över den */
  summary_text: string | null;
  grouping: BillingGrouping;
}>;

function cleanPatch(patch: InvoicePatch): InvoicePatch | null {
  const out: InvoicePatch = {};
  if ("invoice_date" in patch) {
    if (patch.invoice_date !== null && !isDate(patch.invoice_date)) return null;
    out.invoice_date = patch.invoice_date ?? null;
  }
  if ("payment_terms_days" in patch) {
    const d = Number(patch.payment_terms_days);
    if (!Number.isInteger(d) || d < 0 || d > 365) return null;
    out.payment_terms_days = d;
  }
  for (const k of ["your_reference", "order_reference", "invoice_text", "summary_text"] as const) {
    if (k in patch) out[k] = (patch[k] ?? "").trim().slice(0, k === "invoice_text" || k === "summary_text" ? 1000 : 120) || null;
  }
  if ("grouping" in patch) {
    if (!patch.grouping || !GROUPINGS.includes(patch.grouping)) return null;
    out.grouping = patch.grouping;
  }
  return out;
}

/** Uppgifter på ett utkast (fakturadatum, referenser, text, gruppering). */
export async function updateInvoice(invoiceId: string, patch: InvoicePatch): Promise<Result> {
  const tr = await getT();
  const clean = cleanPatch(patch);
  if (!clean) return { error: tr("Kontrollera fälten och försök igen.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  // Egen text = Claude rör den inte längre. Tömd text = Claude får skriva en ny.
  const row = "summary_text" in clean ? { ...clean, summary_edited: Boolean(clean.summary_text), summary_basis: null } : clean;
  const { data, error } = await supabase.from("invoices").update(row).eq("id", invoiceId).select("id");
  refresh(invoiceId);
  if (!error && !data?.length) return { error: tr("Fakturan är godkänd – öppna den igen för att ändra") };
  return fail(error, "Ändringen kunde inte sparas.");
}

type RowInput = { description: string; quantity: number; unit: string; unit_price: number };

function cleanRow(row: RowInput): RowInput | null {
  const description = row.description.trim().slice(0, 300);
  const unit = row.unit.trim().slice(0, 10) || "st";
  if (!description || !Number.isFinite(row.quantity) || !Number.isFinite(row.unit_price)) return null;
  if (Math.abs(row.quantity) > 100000 || Math.abs(row.unit_price) > 100_000_000) return null;
  return { description, unit, quantity: Math.round(row.quantity * 100) / 100, unit_price: Math.round(row.unit_price * 100) / 100 };
}

/** Egen rad: fastpris, utlägg, licens … (negativt belopp = rabatt). */
export async function addInvoiceRow(invoiceId: string, row: RowInput): Promise<Result> {
  const tr = await getT();
  const clean = cleanRow(row);
  if (!clean) return { error: tr("Fyll i text, antal och pris.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { error } = await supabase.from("invoice_rows").insert({ invoice_id: invoiceId, kind: "manual", position: Math.floor(Date.now() / 1000), ...clean });
  refresh(invoiceId);
  return fail(error, "Raden kunde inte sparas.");
}

export async function updateInvoiceRow(invoiceId: string, rowId: string, row: RowInput): Promise<Result> {
  const tr = await getT();
  const clean = cleanRow(row);
  if (!clean) return { error: tr("Fyll i text, antal och pris.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { data, error } = await supabase.from("invoice_rows").update(clean).eq("id", rowId).eq("invoice_id", invoiceId).select("id");
  refresh(invoiceId);
  if (!error && !data?.length) return { error: tr("Raden kunde inte sparas.") };
  return fail(error, "Raden kunde inte sparas.");
}

export async function deleteInvoiceRow(invoiceId: string, rowId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { data, error } = await supabase.from("invoice_rows").delete().eq("id", rowId).eq("invoice_id", invoiceId).select("id");
  refresh(invoiceId);
  if (!error && !data?.length) return { error: tr("Raden kunde inte tas bort.") };
  return fail(error, "Raden kunde inte tas bort.");
}

/**
 * Claude skriver (eller skriver om) sammanfattningen på ett utkast om underlaget har ändrats. Anropas i
 * bakgrunden från fakturan, så att sidan inte väntar på Claude, och innan fakturan godkänns.
 */
export async function ensureInvoiceSummary(invoiceId: string): Promise<SummaryState | null> {
  if (!isSupabaseConfigured) return null;
  await client();
  return ensureInvoiceSummaryFor(invoiceId);
}

/** Steg 2 → 3. Låser tiden och raderna. Sammanfattningen skrivs klart först, så att den följer med. */
export async function approveInvoice(invoiceId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  await ensureInvoiceSummaryFor(invoiceId);
  const { error } = await supabase.rpc("invoice_approve", { p_invoice: invoiceId });
  refresh(invoiceId);
  revalidatePath("/tidrapportering");
  return fail(error, "Fakturan kunde inte godkännas.");
}

/** Godkänner flera utkast från granskningslistan. Stannar vid första felet; det som hann godkännas räknas. */
export async function approveInvoices(invoiceIds: string[]): Promise<Result & { count?: number }> {
  const tr = await getT();
  if (!invoiceIds.length) return { error: tr("Välj minst en faktura.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  await Promise.all(invoiceIds.map((id) => ensureInvoiceSummaryFor(id)));
  // Alla samtidigt – varje faktura godkänns var för sig i databasen, så ett fel stoppar inte de andra
  const results = await Promise.all(invoiceIds.map((id) => supabase.rpc("invoice_approve", { p_invoice: id })));
  let count = 0;
  let failure: Result = {};
  for (const [i, { error }] of results.entries()) {
    if (error) {
      if (!failure.error) failure = await fail(error, "Fakturan kunde inte godkännas.");
      continue;
    }
    count++;
    revalidatePath(`/fakturering/${invoiceIds[i]}`);
  }
  refresh();
  if (count) revalidatePath("/tidrapportering");
  return { ...failure, count };
}

/** Tillbaka till utkast – tiden låses upp. */
export async function reopenInvoice(invoiceId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { error } = await supabase.rpc("invoice_reopen", { p_invoice: invoiceId });
  refresh(invoiceId);
  revalidatePath("/tidrapportering");
  return fail(error, "Fakturan kunde inte öppnas igen.");
}

/** Tar bort ett utkast. Tiden blir fri och dyker upp i underlaget igen. Går sedan tillbaka till `back`. */
export async function deleteInvoice(invoiceId: string, back = "/fakturering"): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { error } = await supabase.rpc("invoice_delete", { p_invoice: invoiceId });
  if (error) return fail(error, "Utkastet kunde inte tas bort.");
  refresh();
  redirect(back.startsWith("/fakturering") ? back : "/fakturering");
}

/** Steg 3 → 4 (bara admin). Ersätts av "Skicka till Fortnox" när kopplingen finns. */
export async function markInvoicesSent(invoiceIds: string[]): Promise<Result & { count?: number }> {
  const tr = await getT();
  if (!invoiceIds.length) return { error: tr("Välj minst en faktura.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { data, error } = await supabase.rpc("invoice_mark_sent", { p_invoices: invoiceIds });
  refresh();
  for (const id of invoiceIds) revalidatePath(`/fakturering/${id}`);
  if (error) return fail(error, "Fakturorna kunde inte markeras som skickade.");
  return { count: Number(data ?? 0) };
}

/** Kundens faktureringsuppgifter. Med `applyTo` uppdateras även kundens utkast. */
export async function saveBillingSettings(projectId: string, settings: BillingSettings, applyTo?: string): Promise<Result> {
  const tr = await getT();
  const days = Number(settings.payment_terms_days);
  if (!Number.isInteger(days) || days < 0 || days > 365) return { error: tr("Betalningsvillkor anges i dagar (0–365).") };
  if (!GROUPINGS.includes(settings.grouping)) return { error: tr("Kontrollera fälten och försök igen.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const text = (v: string | null, max = 120) => (v ?? "").trim().slice(0, max) || null;
  const row = {
    project_id: projectId,
    fortnox_customer_number: text(settings.fortnox_customer_number, 20),
    your_reference: text(settings.your_reference),
    order_reference: text(settings.order_reference),
    payment_terms_days: days,
    invoice_text: text(settings.invoice_text, 1000),
    grouping: settings.grouping,
  };
  const { supabase } = await client();
  const { error } = await supabase.from("project_billing").upsert(row, { onConflict: "project_id" });
  if (error) return fail(error, "Uppgifterna kunde inte sparas.");
  // Kundnumret följer alltid med till kundens öppna fakturor (utkast och godkända) – det behövs för Fortnox
  const { error: numberError } = await supabase.rpc("invoice_set_customer_number", { p_project: projectId, p_number: row.fortnox_customer_number });
  if (numberError) return fail(numberError, "Kundnumret kunde inte föras över till kundens öppna fakturor.");
  if (applyTo) {
    const { fortnox_customer_number: _skip, project_id: _p, ...rest } = row;
    void _skip;
    void _p;
    const res = await updateInvoice(applyTo, rest);
    if (res.error) return res;
  }
  refresh(applyTo);
  return {};
}

/** Från vilket datum Hilltop fakturerar (tid före räknas som fakturerad i Severa). Bara admin. */
export async function setBillingStart(date: string): Promise<Result> {
  const tr = await getT();
  if (!isDate(date)) return { error: tr("Välj ett datum.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const { supabase } = await client();
  const { data, error } = await supabase.from("app_settings").update({ billing_start_date: date }).eq("id", 1).select("id");
  if (!error && !data?.length) return { error: tr("Bara admin kan ändra den här inställningen.") };
  refresh();
  return fail(error, "Datumet kunde inte sparas.");
}
