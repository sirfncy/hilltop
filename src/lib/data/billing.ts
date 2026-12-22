import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { projectMoney, subprojectMoney } from "@/lib/data/money";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAppSettingsRow } from "@/lib/settings";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { getFortnoxStatus } from "@/lib/fortnox";
import type { Profile } from "@/lib/types";
import {
  DEFAULT_BILLING_START,
  EMPTY_BILLING_SETTINGS,
  type BillingCustomer,
  type BillingGrouping,
  type BillingSettings,
  type FortnoxInfo,
  type InvoiceDetail,
  type InvoiceEntry,
  type InvoiceIndexItem,
  type InvoiceRow,
  type InvoiceStatus,
  type InvoiceSummary,
} from "@/lib/billing";

/*
 * Fakturering: underlag, fakturor och en enskild faktura.
 * Admin ser alla kunder; övriga ser bara kunder där de är projektledare (styrs av RLS i databasen).
 * Utan Supabase visas demodata – inget sparas.
 */

/** Får personen se Fakturering? Admin alltid, andra om de är projektledare för minst en kund. */
export const isBillingManager = cache(async (profile: Profile | null): Promise<boolean> => {
  if (!profile || profile.user_type === "kund") return false;
  if (profile.role === "admin") return true;
  if (!isSupabaseConfigured) return profile.id === DEMO_PM_ID;
  const supabase = await createClient();
  const { count, error } = await supabase.from("projects").select("id", { count: "exact", head: true }).eq("project_manager_id", profile.id);
  if (error) return false;
  return (count ?? 0) > 0;
});

/** Tid före det här datumet räknas som redan fakturerad (i Severa). */
export async function getBillingStart(): Promise<string> {
  if (!isSupabaseConfigured) return DEFAULT_BILLING_START;
  const v = (await getAppSettingsRow())?.billing_start_date;
  return typeof v === "string" ? v : DEFAULT_BILLING_START;
}

/** Fortnox-kopplingen (utan nycklar) för den som får fakturera. */
export const getFortnoxInfo = cache(async (): Promise<FortnoxInfo> => {
  if (!isSupabaseConfigured) {
    return { configured: true, connected: true, company_name: "Demo AB", organization_number: "556000-0000", connected_at: "2026-12-01T09:00:00Z", connected_by_name: "Admin Andersson", needs_reconnect: false, article_number: "1" };
  }
  const [status, settings, { names }] = await Promise.all([getFortnoxStatus(), getAppSettingsRow(), lookups()]);
  const connectedBy = status.connected_by ? (names.get(status.connected_by) ?? null) : null;
  return {
    configured: status.configured,
    connected: status.connected,
    company_name: status.company_name,
    organization_number: status.organization_number,
    connected_at: status.connected_at,
    connected_by_name: connectedBy,
    needs_reconnect: status.needs_reconnect,
    article_number: (settings?.fortnox_article_number as string | null) ?? null,
  };
});

type ProjectMeta = { id: string; name: string; code: string | null; icon_url: string | null; project_manager_id: string | null; hourly_rate: number | null };

const num = (v: unknown) => (v == null ? 0 : Number(v));
const numOrNull = (v: unknown) => (v == null ? null : Number(v));

/** Steg 1: kunderna du får fakturera, med det som är redo att faktureras t.o.m. `to`. */
export async function getBillingOverview(to: string): Promise<BillingCustomer[]> {
  if (!isSupabaseConfigured) return demoOverview();
  const supabase = await createClient();
  const [{ data, error }, { meta, names, avatars }, { data: settings }] = await Promise.all([
    supabase.rpc("billing_overview", { p_to: to }),
    lookups(),
    supabase.from("project_billing").select("*"),
  ]);
  if (error) {
    console.error("getBillingOverview:", error.message);
    throw new Error("Faktureringsunderlaget kunde inte hämtas.");
  }
  const settingsOf = new Map((settings ?? []).map((s) => [s.project_id as string, toSettings(s)]));
  return (data as Record<string, unknown>[])
    .map((r) => {
      const p = meta.get(r.project_id as string);
      const pmId = p?.project_manager_id ?? null;
      return {
        project_id: r.project_id as string,
        name: p?.name ?? "Kund",
        code: p?.code ?? null,
        icon_url: p?.icon_url ?? null,
        manager: pmId && names.has(pmId) ? { id: pmId, name: names.get(pmId) ?? null, avatar_url: avatars.get(pmId) ?? null } : null,
        ready_hours: num(r.ready_hours),
        ready_amount: num(r.ready_amount),
        missing_rate_hours: num(r.missing_rate_hours),
        held_hours: num(r.held_hours),
        pending_hours: num(r.pending_hours),
        oldest_date: (r.oldest_date as string | null) ?? null,
        draft_id: (r.draft_id as string | null) ?? null,
        fortnox_customer_number: settingsOf.get(r.project_id as string)?.fortnox_customer_number ?? null,
        settings: settingsOf.get(r.project_id as string) ?? EMPTY_BILLING_SETTINGS,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

type InvoiceDbRow = {
  id: string;
  project_id: string | null;
  status: InvoiceStatus;
  period_start: string | null;
  period_end: string | null;
  amount: number | string;
  invoice_date: string | null;
  payment_terms_days: number;
  your_reference: string | null;
  order_reference: string | null;
  invoice_text: string | null;
  grouping: BillingGrouping;
  vat_rate: number | string;
  currency: string;
  fortnox_customer_number: string | null;
  fortnox_document_number: string | null;
  fortnox_status: InvoiceSummary["fortnox_status"];
  fortnox_error: string | null;
  approved_at: string | null;
  approved_by: string | null;
  sent_at: string | null;
  sent_by: string | null;
  created_at: string;
  invoice_rows: { quantity: number | string; unit: string; unit_price: number | string | null }[];
};

const INVOICE_COLUMNS =
  "id, project_id, status, period_start, period_end, amount, invoice_date, payment_terms_days, your_reference, order_reference, invoice_text, grouping, vat_rate, currency, fortnox_customer_number, fortnox_document_number, fortnox_status, fortnox_error, approved_at, approved_by, sent_at, sent_by, created_at, invoice_rows(quantity, unit, unit_price)";

function toSummary(r: InvoiceDbRow, meta: Map<string, ProjectMeta>, names: Map<string, string | null>): InvoiceSummary {
  const p = r.project_id ? meta.get(r.project_id) : undefined;
  const rows = r.invoice_rows ?? [];
  return {
    id: r.id,
    project_id: r.project_id,
    project_name: p?.name ?? "Kund",
    code: p?.code ?? null,
    icon_url: p?.icon_url ?? null,
    manager_name: p?.project_manager_id ? (names.get(p.project_manager_id) ?? null) : null,
    status: r.status,
    period_start: r.period_start,
    period_end: r.period_end,
    amount: num(r.amount),
    hours: rows.filter((x) => x.unit === "h").reduce((s, x) => s + num(x.quantity), 0),
    row_count: rows.length,
    missing_price: rows.some((x) => x.unit_price == null),
    invoice_date: r.invoice_date,
    fortnox_customer_number: r.fortnox_customer_number,
    fortnox_document_number: r.fortnox_document_number,
    fortnox_status: r.fortnox_status,
    fortnox_error: r.fortnox_error,
    approved_at: r.approved_at,
    approved_by_name: r.approved_by ? (names.get(r.approved_by) ?? null) : null,
    sent_at: r.sent_at,
    sent_by_name: r.sent_by ? (names.get(r.sent_by) ?? null) : null,
    created_at: r.created_at,
  };
}

/** Kunder och personer – hämtas en gång per sidvisning och delas av allt som behöver namn och ikoner. */
const lookups = cache(async () => {
  const supabase = await createClient();
  const [{ data: projects, error }, { data: people }, money] = await Promise.all([
    supabase.from("projects").select("id, name, code, icon_url, project_manager_id"),
    supabase.from("profiles").select("id, full_name, email, avatar_url"),
    projectMoney(supabase),
  ]);
  if (error) {
    console.error("billing lookups:", error.message);
    throw new Error("Kunderna kunde inte hämtas.");
  }
  return {
    meta: new Map(((projects ?? []) as ProjectMeta[]).map((p) => [p.id, { ...p, hourly_rate: money.get(p.id)?.hourly_rate ?? null }])),
    names: new Map((people ?? []).map((p) => [p.id as string, ((p.full_name as string | null) ?? (p.email as string | null)) || null])),
    avatars: new Map((people ?? []).map((p) => [p.id as string, (p.avatar_url as string | null) ?? null])),
  };
});

/**
 * Fakturorna som visas i stegen: alla utkast och godkända, och de skickade för perioden `from`–`to`
 * (fakturans period). Förr hämtades de 200 senaste skickade med alla rader vid varje sidvisning.
 */
export const getInvoices = cache(async (from: string, to: string): Promise<InvoiceSummary[]> => {
  if (!isSupabaseConfigured) return demoInvoices();
  const supabase = await createClient();
  const [open, sent, { meta, names }] = await Promise.all([
    fetchAll<InvoiceDbRow>((a, b) => supabase.from("invoices").select(INVOICE_COLUMNS).in("status", ["utkast", "klar"]).order("id").range(a, b)),
    fetchAll<InvoiceDbRow>((a, b) =>
      supabase.from("invoices").select(INVOICE_COLUMNS).in("status", ["skickad", "betald"]).gte("period_end", from).lte("period_end", to).order("id").range(a, b),
    ),
    lookups(),
  ]);
  if (open.error || sent.error) {
    console.error("getInvoices:", open.error?.message ?? sent.error?.message);
    throw new Error("Fakturorna kunde inte hämtas.");
  }
  return [...open.data, ...sent.data].map((r) => toSummary(r, meta, names));
});

/** Alla fakturor du ser, med bara det som behövs för kön och jämförelsen mot förra fakturan. */
export const getInvoiceIndex = cache(async (): Promise<InvoiceIndexItem[]> => {
  if (!isSupabaseConfigured) return demoInvoices();
  const supabase = await createClient();
  const [{ data, error }, { meta }] = await Promise.all([
    fetchAll<{ id: string; project_id: string | null; status: InvoiceStatus; amount: number | string; period_start: string | null; period_end: string | null }>((a, b) =>
      supabase.from("invoices").select("id, project_id, status, amount, period_start, period_end").order("id").range(a, b),
    ),
    lookups(),
  ]);
  if (error) console.error("getInvoiceIndex:", error.message);
  return data.map((r) => ({ ...r, amount: num(r.amount), project_name: (r.project_id && meta.get(r.project_id)?.name) || "Kund" }));
});

/** En faktura med rader, tidposter, pausad tid och kundens inställningar. */
export async function getInvoice(id: string): Promise<InvoiceDetail | null> {
  if (!isSupabaseConfigured) return demoInvoice(id);
  const supabase = await createClient();
  const [{ data: inv, error }, { meta, names }, { data: rows, error: rowsError }, entries, me] = await Promise.all([
    supabase.from("invoices").select(INVOICE_COLUMNS).eq("id", id).maybeSingle(),
    lookups(),
    supabase.from("invoice_rows").select("id, kind, position, description, quantity, unit, unit_price, subproject_id").eq("invoice_id", id).order("position"),
    fetchAll<EntryDb>((from, to) => supabase.from("time_entries").select(ENTRY_COLUMNS).eq("invoice_id", id).order("id").range(from, to) as unknown as PromiseLike<{ data: EntryDb[] | null; error: { message: string } | null }>),
    getCurrentProfile(),
  ]);
  if (error) {
    console.error("getInvoice:", error.message);
    throw new Error("Fakturan kunde inte hämtas.");
  }
  // En faktura utan rader eller tid ska inte kunna visas (eller skickas) för att läsningen misslyckades
  if (rowsError || entries.error) throw new Error(`getInvoice: ${rowsError?.message ?? entries.error?.message}`);
  if (!inv) return null;
  const r = inv as unknown as InvoiceDbRow;
  const [held, settings, subRates, summary] = await Promise.all([
    r.status === "utkast" && r.project_id
      ? supabase.from("time_entries").select(ENTRY_COLUMNS).eq("project_id", r.project_id).eq("billing_hold", true).is("invoice_id", null).eq("status", "approved").eq("billable", true).lte("date", r.period_end ?? "9999-12-31").limit(500)
      : Promise.resolve({ data: [] as EntryDb[], error: null }),
    r.project_id ? getBillingSettings(r.project_id) : Promise.resolve(null),
    subprojectRates(r.project_id),
    // Egen fråga, så att fakturan går att öppna även innan kolumnerna finns i databasen
    supabase.from("invoices").select("summary_text, summary_edited").eq("id", id).maybeSingle().then((res) => (res.error ? { data: null } : res)),
  ]);
  if (held.error) throw new Error(`getInvoice held: ${held.error.message}`);
  const project = r.project_id ? meta.get(r.project_id) : undefined;
  const mapEntry = (e: EntryDb) => toEntry(e, project?.hourly_rate ?? null, subRates);
  return {
    ...toSummary(r, meta, names),
    your_reference: r.your_reference,
    order_reference: r.order_reference,
    invoice_text: r.invoice_text,
    summary_text: (summary.data?.summary_text as string | null | undefined) ?? null,
    summary_edited: summary.data ? Boolean(summary.data.summary_edited) : null,
    grouping: r.grouping,
    payment_terms_days: r.payment_terms_days,
    vat_rate: num(r.vat_rate),
    currency: r.currency,
    rows: (rows ?? []).map((x) => ({
      id: x.id as string,
      kind: x.kind as InvoiceRow["kind"],
      position: x.position as number,
      description: x.description as string,
      quantity: num(x.quantity),
      unit: x.unit as string,
      unit_price: numOrNull(x.unit_price),
    })),
    entries: entries.data.map(mapEntry).sort(byDate),
    held: ((held.data ?? []) as EntryDb[]).map(mapEntry).sort(byDate),
    settings,
    can_send: me?.role === "admin",
  };
}

const byDate = (a: InvoiceEntry, b: InvoiceEntry) => a.date.localeCompare(b.date) || (a.person ?? "").localeCompare(b.person ?? "", "sv");

type EntryDb = {
  id: string;
  date: string;
  hours: number | string;
  invoice_hours: number | string | null;
  description: string | null;
  subproject_id: string | null;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
  tasks: { number: number | null; title: string } | null;
  projects: { code: string | null } | null;
  subprojects: { name: string } | null;
  work_types: { name: string } | null;
};

const ENTRY_COLUMNS =
  "id, date, hours, invoice_hours, description, subproject_id, profiles!time_entries_user_id_fkey(full_name, avatar_url), tasks(number, title), projects(code), subprojects(name), work_types(name)";

async function subprojectRates(projectId: string | null): Promise<Map<string, number | null>> {
  if (!projectId) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("subprojects").select("id").eq("project_id", projectId);
  const money = await subprojectMoney(supabase, (data ?? []).map((s) => s.id as string));
  return new Map((data ?? []).map((s) => [s.id as string, money.get(s.id as string)?.hourly_rate ?? null]));
}

function toEntry(e: EntryDb, projectRate: number | null, subRates: Map<string, number | null>): InvoiceEntry {
  const subRate = e.subproject_id ? subRates.get(e.subproject_id) : null;
  return {
    id: e.id,
    date: e.date,
    hours: num(e.hours),
    invoice_hours: numOrNull(e.invoice_hours),
    description: e.description,
    person: e.profiles?.full_name ?? null,
    avatar_url: e.profiles?.avatar_url ?? null,
    task_key: e.tasks && e.projects?.code && e.tasks.number ? `${e.projects.code}-${e.tasks.number}` : null,
    task_title: e.tasks?.title ?? null,
    subproject: e.subprojects?.name ?? null,
    work_type: e.work_types?.name ?? null,
    rate: subRate ?? projectRate,
  };
}

/** Kundens faktureringsuppgifter (standardvärden för nya fakturor). */
export async function getBillingSettings(projectId: string): Promise<BillingSettings> {
  if (!isSupabaseConfigured) return projectId === "webb" ? { ...EMPTY_BILLING_SETTINGS, fortnox_customer_number: "1042", your_reference: "Lina Kund" } : EMPTY_BILLING_SETTINGS;
  const supabase = await createClient();
  const { data, error } = await supabase.from("project_billing").select("*").eq("project_id", projectId).maybeSingle();
  // Tomma fält vid läsfel hade kunnat sparas över de riktiga uppgifterna
  if (error) throw new Error(`getBillingSettings: ${error.message}`);
  return data ? toSettings(data) : EMPTY_BILLING_SETTINGS;
}

function toSettings(data: Record<string, unknown>): BillingSettings {
  return {
    fortnox_customer_number: (data.fortnox_customer_number as string | null) ?? null,
    your_reference: (data.your_reference as string | null) ?? null,
    order_reference: (data.order_reference as string | null) ?? null,
    payment_terms_days: Number(data.payment_terms_days ?? 30),
    invoice_text: (data.invoice_text as string | null) ?? null,
    grouping: (data.grouping as BillingGrouping) ?? "work_type",
  };
}

/* ---------- Demoläge ---------- */

/** Maja (demoanvändaren) är projektledare för Fjällstugan i demoläge. */
const DEMO_PM_ID = "demo-user";

function demoOverview(): BillingCustomer[] {
  const base = { icon_url: null, missing_rate_hours: 0, held_hours: 0, pending_hours: 0, draft_id: null, fortnox_customer_number: "1001", settings: { ...EMPTY_BILLING_SETTINGS, fortnox_customer_number: "1001" } };
  return [
    { ...base, project_id: "app", name: "Fjällstugan", code: "APP", manager: { id: "demo-user", name: "Maja Ek", avatar_url: null }, ready_hours: 46.5, ready_amount: 51150, oldest_date: "2026-11-03", pending_hours: 2 },
    { ...base, project_id: "webb", name: "Kund AB", code: "WEB", manager: { id: "demo-anna", name: "Anna Berg", avatar_url: null }, ready_hours: 0, ready_amount: 0, oldest_date: null, draft_id: "demo-draft", held_hours: 3 },
    { ...base, project_id: "bank", name: "Nordbanken", code: "NOR", manager: { id: "demo-erik", name: "Erik Lund", avatar_url: null }, ready_hours: 62, ready_amount: 74400, oldest_date: "2026-10-28", fortnox_customer_number: null, settings: EMPTY_BILLING_SETTINGS },
    { ...base, project_id: "brand", name: "Lindgrens", code: "LIN", manager: null, ready_hours: 12, ready_amount: 0, missing_rate_hours: 12, oldest_date: "2026-11-12" },
    { ...base, project_id: "arkiv", name: "Strandhotellet", code: "STR", manager: { id: "demo-anna", name: "Anna Berg", avatar_url: null }, ready_hours: 0, ready_amount: 0, oldest_date: null },
  ];
}

const DEMO_SUMMARY_BASE = {
  icon_url: null,
  period_start: "2026-11-01",
  period_end: "2026-11-30",
  row_count: 3,
  missing_price: false,
  invoice_date: null,
  fortnox_document_number: null,
  fortnox_status: null,
  fortnox_error: null,
  approved_at: null,
  approved_by_name: null,
  sent_at: null,
  sent_by_name: null,
  created_at: "2026-12-02T08:00:00Z",
};

function demoInvoices(): InvoiceSummary[] {
  return [
    { ...DEMO_SUMMARY_BASE, id: "demo-draft", project_id: "webb", project_name: "Kund AB", code: "WEB", manager_name: "Anna Berg", status: "utkast", amount: 47450, hours: 36.5, row_count: 5, fortnox_customer_number: "1042" },
    { ...DEMO_SUMMARY_BASE, id: "demo-draft-2", project_id: "sjo", project_name: "Sjöviken", code: "SJO", manager_name: "Maja Ek", status: "utkast", amount: 18750, hours: 15, row_count: 2, fortnox_customer_number: null },
    { ...DEMO_SUMMARY_BASE, id: "demo-approved", project_id: "strand", project_name: "Strandhotellet", code: "STR", manager_name: "Anna Berg", status: "klar", amount: 28600, hours: 26, row_count: 2, fortnox_customer_number: "1017", invoice_date: "2026-12-03", approved_at: "2026-12-03T09:12:00Z", approved_by_name: "Anna Berg" },
    { ...DEMO_SUMMARY_BASE, id: "demo-sent-1", project_id: "webb", project_name: "Kund AB", code: "WEB", manager_name: "Anna Berg", status: "skickad", period_start: "2026-10-01", period_end: "2026-10-31", amount: 81400, hours: 74, fortnox_customer_number: "1042", invoice_date: "2026-11-03", approved_at: "2026-11-02T14:00:00Z", approved_by_name: "Anna Berg", sent_at: "2026-11-03T08:30:00Z", sent_by_name: "Admin Andersson", fortnox_document_number: "1187", fortnox_status: "sent" },
    { ...DEMO_SUMMARY_BASE, id: "demo-sent-2", project_id: "app", project_name: "Fjällstugan", code: "APP", manager_name: "Maja Ek", status: "skickad", period_start: "2026-10-01", period_end: "2026-10-31", amount: 39600, hours: 36, fortnox_customer_number: "1001", invoice_date: "2026-11-03", approved_at: "2026-11-02T15:00:00Z", approved_by_name: "Maja Ek", sent_at: "2026-11-03T08:30:00Z", sent_by_name: "Admin Andersson", fortnox_document_number: "1188", fortnox_status: "sent" },
  ];
}

const DEMO_INVOICE_SUMMARY =
  "Den här månaden har vi byggt den nya startsidan, med design och utveckling, och tagit fram sökfunktionen. Vi har också förbättrat bildformaten i toppbilden, påbörjat kontaktsidan och haft löpande avstämningar med er.";

function demoInvoice(id: string): InvoiceDetail | null {
  const summary = demoInvoices().find((i) => i.id === id);
  if (!summary) return null;
  const e = (n: number, date: string, hours: number, person: string, sub: string, work: string, task: string | null, description: string | null, invoice_hours: number | null = null): InvoiceEntry => ({
    id: `demo-e${n}`,
    date,
    hours,
    invoice_hours,
    description,
    person,
    avatar_url: null,
    task_key: task ? task.split(" ")[0] : null,
    task_title: task ? task.split(" ").slice(1).join(" ") : null,
    subproject: sub,
    work_type: work,
    rate: 1250,
  });
  const entries = [
    e(1, "2026-11-03", 6, "Anna Berg", "Ny webbplats", "Design", "WEB-12 Ny startsida", null),
    e(2, "2026-11-04", 7.5, "Erik Lund", "Ny webbplats", "Frontend", "WEB-12 Ny startsida", null),
    e(3, "2026-11-05", 4, "Sara Holm", "Ny webbplats", "Backend", "WEB-15 Sökfunktion", null),
    e(4, "2026-11-10", 8, "Erik Lund", "Ny webbplats", "Frontend", "WEB-14 Bildformat i hero", null),
    e(5, "2026-11-12", 2, "Anna Berg", "Ny webbplats", "Projektledning", null, "Veckomöte med kunden"),
    e(6, "2026-11-18", 6, "Omar Khan", "Ny webbplats", "Backend", "WEB-15 Sökfunktion", "Felsökning av index", 4),
    e(7, "2026-11-24", 5, "Anna Berg", "Ny webbplats", "Design", "WEB-16 Kontaktsida", null),
  ];
  const groups = new Map<string, InvoiceRow>();
  for (const x of entries) {
    const key = `${x.subproject} – ${x.work_type}`;
    const row = groups.get(key) ?? { id: key, kind: "time" as const, position: 0, description: key, quantity: 0, unit: "h", unit_price: x.rate };
    row.quantity += x.invoice_hours ?? x.hours;
    groups.set(key, row);
  }
  const rows: InvoiceRow[] = [
    ...[...groups.values()].sort((a, b) => a.description.localeCompare(b.description, "sv")).map((r, i) => ({ ...r, position: i + 1 })),
    { id: "demo-manual", kind: "manual", position: 1001, description: "Licens för typsnitt", quantity: 1, unit: "st", unit_price: 1825 },
  ];
  return {
    ...summary,
    amount: rows.reduce((s, r) => s + r.quantity * (r.unit_price ?? 0), 0),
    hours: rows.filter((r) => r.unit === "h").reduce((s, r) => s + r.quantity, 0),
    row_count: rows.length,
    your_reference: "Lina Kund",
    order_reference: "PO-2291",
    invoice_text: null,
    // Demoläge: som om Claude redan skrivit texten utifrån tidraderna
    summary_text: DEMO_INVOICE_SUMMARY,
    summary_edited: false,
    grouping: "work_type",
    payment_terms_days: 30,
    vat_rate: 25,
    currency: "SEK",
    rows,
    entries,
    held: id === "demo-draft" ? [e(9, "2026-11-27", 3, "Sara Holm", "Ny webbplats", "Backend", "WEB-18 Inloggning", "Väntar på kundens besked")] : [],
    settings: { fortnox_customer_number: summary.fortnox_customer_number, your_reference: "Lina Kund", order_reference: "PO-2291", payment_terms_days: 30, invoice_text: null, grouping: "work_type" },
    can_send: true,
  };
}
