"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { getT } from "@/lib/locale";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { getInvoice, isBillingManager } from "@/lib/data/billing";
import {
  createFortnoxInvoice,
  deleteFortnoxConnection,
  findFortnoxInvoice,
  fortnoxArticleExists,
  fortnoxConfigured,
  FortnoxError,
  fortnoxLookups,
  getFortnoxCustomer,
  getFortnoxStatus,
  searchFortnoxCustomers,
  type FortnoxCustomer,
} from "@/lib/fortnox";
import { toFortnoxInvoice } from "@/lib/fortnoxInvoice";
import { invoiceIssues } from "@/lib/billing";

/*
 * Fortnox: skicka godkända fakturor, söka kunder och inställningar för kopplingen.
 * Att skicka och ändra kopplingen är admins jobb. Kundens projektledare kan söka kundnummer i Fortnox.
 */

type Result = { error?: string };

const DEMO_ERROR = "Demoläge – inget sparas. Koppla Supabase för att skapa på riktigt.";

const message = (e: unknown, fallback: string) => (e instanceof FortnoxError ? e.message : fallback);

async function requireAdmin(): Promise<string | null> {
  const tr = await getT();
  const profile = await getCurrentProfile();
  if (profile?.role !== "admin") return tr("Bara admin kan ändra Fortnox-kopplingen.");
  return null;
}

export type SendResult = { id: string; name: string; document_number?: string; error?: string };

/**
 * Steg 3 → 4: skapar fakturorna i Fortnox (som ej bokförda), en i taget. Varje faktura som går fram
 * flyttas till Skickade med Fortnox fakturanummer. Går något fel stannar just den fakturan som godkänd,
 * med felet utskrivet, och de andra skickas ändå.
 */
export async function sendInvoicesToFortnox(invoiceIds: string[]): Promise<Result & { results?: SendResult[] }> {
  const tr = await getT();
  if (!invoiceIds.length) return { error: tr("Välj minst en faktura.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const denied = await requireAdmin();
  if (denied) return { error: tr("Bara admin kan skicka fakturor") };
  const status = await getFortnoxStatus();
  if (!status.configured) return { error: tr("Fortnox är inte uppsatt än.") };
  if (!status.connected) return { error: tr("Koppla Fortnox först.") };
  if (status.needs_reconnect) return { error: tr("Fortnox-kopplingen har gått ut – koppla Fortnox igen") };

  const supabase = await createClient();
  const [tz, settings] = await Promise.all([getTimeZone(), supabase.from("app_settings").select("fortnox_article_number").eq("id", 1).maybeSingle()]);
  const today = todayInTz(tz);
  const articleNumber = (settings.data?.fortnox_article_number as string | null) ?? null;

  let lookups: { units: string[]; terms: string[] };
  try {
    lookups = await fortnoxLookups();
  } catch (e) {
    return { error: tr(message(e, "Fortnox svarar inte just nu – försök igen om en stund")) };
  }

  const results: SendResult[] = [];
  for (const id of invoiceIds) {
    const before = await getInvoice(id).catch(() => null);
    const name = before?.project_name ?? tr("Faktura");
    if (!before || before.status !== "klar") {
      results.push({ id, name, error: tr("Fakturan är inte godkänd") });
      continue;
    }
    const { data: claimed, error: claimError } = await supabase.rpc("invoice_fortnox_claim", { p_invoice: id });
    if (claimError || !claimed) {
      results.push({ id, name, error: tr("Fakturan skickas redan eller är inte godkänd") });
      continue;
    }
    try {
      // Läses om nu när fakturan är låst för sändning, så att det som skickas är det som gäller just nu
      const inv = await getInvoice(id);
      if (!inv || inv.status !== "klar") throw new FortnoxError("Fakturan är inte godkänd");
      const blocking = invoiceIssues(inv);
      if (blocking.length) throw new FortnoxError(blocking[0]);
      // Skapad tidigare (t.ex. om förra försöket bröts)? Då används den i stället för att skapa en till.
      const existing = await findFortnoxInvoice(inv.id);
      // Har fakturan ändrats sedan dess stämmer inte beloppen: stanna i stället för att markera fel belopp som skickat
      const net = inv.rows.reduce((sum, r) => sum + r.quantity * (r.unit_price ?? 0), 0);
      if (existing?.net != null && Math.abs(existing.net - net) > 1) {
        throw new FortnoxError("Fakturan finns redan i Fortnox med ett annat belopp. Makulera den där eller öppna fakturan här och rätta den.");
      }
      const documentNumber = existing?.number ?? (await createFortnoxInvoice(toFortnoxInvoice(inv, { ...lookups, articleNumber, ourReference: inv.manager_name, today })));
      const { error: saveError } = await supabase.rpc("invoice_fortnox_result", { p_invoice: id, p_document_number: documentNumber, p_error: null });
      if (saveError) {
        // Fakturan finns i Fortnox men Hilltop vet inte om det – nästa försök hittar den och skapar ingen dubblett
        console.error("fortnox result:", id, saveError.message);
        results.push({ id, name, error: tr("Fakturan skapades i Fortnox ({n}) men kunde inte markeras som skickad här. Försök igen om några minuter.", { n: documentNumber }) });
        continue;
      }
      results.push({ id, name, document_number: documentNumber });
    } catch (e) {
      const text = message(e, "Fakturan kunde inte skickas till Fortnox");
      console.error("fortnox send:", id, e instanceof Error ? e.message : e);
      await supabase.rpc("invoice_fortnox_result", { p_invoice: id, p_document_number: null, p_error: text });
      results.push({ id, name, error: tr(text) });
      // Kopplingen fungerar inte alls – ingen idé att försöka med resten
      if (e instanceof FortnoxError && e.reconnect) break;
    }
  }

  revalidatePath("/fakturering");
  for (const id of invoiceIds) revalidatePath(`/fakturering/${id}`);
  return { results };
}

/** Söker kunder i Fortnox (för att välja kundnummer). Admin och projektledare. */
export async function findFortnoxCustomers(query: string): Promise<Result & { customers?: FortnoxCustomer[] }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { customers: demoCustomers(query) };
  if (!(await isBillingManager(await getCurrentProfile()))) return { error: tr("Du har inte behörighet.") };
  if (!fortnoxConfigured) return { error: tr("Fortnox är inte uppsatt än.") };
  try {
    return { customers: await searchFortnoxCustomers(query) };
  } catch (e) {
    return { error: tr(message(e, "Kunderna kunde inte hämtas från Fortnox.")) };
  }
}

/** Kontrollerar ett kundnummer mot Fortnox. */
export async function checkFortnoxCustomer(number: string): Promise<Result & { customer?: FortnoxCustomer | null }> {
  const tr = await getT();
  const n = number.trim();
  if (!n) return { customer: null };
  if (!isSupabaseConfigured) return { customer: demoCustomers("").find((c) => c.number === n) ?? null };
  if (!(await isBillingManager(await getCurrentProfile()))) return { error: tr("Du har inte behörighet.") };
  if (!fortnoxConfigured) return { error: tr("Fortnox är inte uppsatt än.") };
  try {
    return { customer: await getFortnoxCustomer(n) };
  } catch (e) {
    return { error: tr(message(e, "Kunden kunde inte hämtas från Fortnox.")) };
  }
}

/** Artikel för tidsrader. Tom = ingen artikel (Fortnox standardkonto för försäljning används). */
export async function saveFortnoxArticle(articleNumber: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const denied = await requireAdmin();
  if (denied) return { error: denied };
  const value = articleNumber.trim().slice(0, 50) || null;
  if (value) {
    const status = await getFortnoxStatus();
    if (status.connected && !status.needs_reconnect) {
      try {
        if (!(await fortnoxArticleExists(value))) return { error: tr("Artikeln finns inte i Fortnox – kontrollera artikelnumret") };
      } catch (e) {
        return { error: tr(message(e, "Artikeln kunde inte kontrolleras i Fortnox.")) };
      }
    }
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("app_settings").update({ fortnox_article_number: value }).eq("id", 1).select("id");
  if (error || !data?.length) return { error: tr("Inställningen kunde inte sparas.") };
  revalidatePath("/fakturering");
  return {};
}

/** Kopplar från Fortnox för hela företaget. */
export async function disconnectFortnox(): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO_ERROR) };
  const denied = await requireAdmin();
  if (denied) return { error: denied };
  try {
    await deleteFortnoxConnection();
  } catch (e) {
    return { error: tr(message(e, "Fortnox kunde inte kopplas från.")) };
  }
  revalidatePath("/fakturering");
  return {};
}

function demoCustomers(query: string): FortnoxCustomer[] {
  const all: FortnoxCustomer[] = [
    { number: "1001", name: "Fjällstugan AB", organisation_number: "556677-1122", email: "faktura@fjallstugan.se", your_reference: "Per Fjäll", active: true },
    { number: "1017", name: "Strandhotellet i Varberg AB", organisation_number: "556123-4567", email: null, your_reference: null, active: true },
    { number: "1042", name: "Kund AB", organisation_number: "556000-1042", email: "ekonomi@kund.se", your_reference: "Lina Kund", active: true },
    { number: "1063", name: "Nordbanken", organisation_number: "502010-3344", email: "ap@nordbanken.se", your_reference: "Inköp", active: true },
  ];
  const q = query.trim().toLowerCase();
  return q ? all.filter((c) => c.name.toLowerCase().includes(q) || c.number.startsWith(q)) : all;
}
