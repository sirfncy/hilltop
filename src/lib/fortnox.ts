import { safeFetch } from "@/lib/safeFetch";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

/**
 * Koppling till Fortnox (bara på servern). En koppling för hela företaget, som admin gör under Fakturering.
 *
 * Uppsättning: skapa en integration i Fortnox Developer Portal (kräver utvecklarlicens) och fyll i
 * FORTNOX_CLIENT_ID och FORTNOX_CLIENT_SECRET. Redirect URI: <APP_URL>/api/fortnox/callback.
 * Slå på "Service account" för integrationen – då hör kopplingen till företaget och inte till den
 * som kopplade (bara en systemadministratör i Fortnox kan godkänna den). Sätt FORTNOX_ACCOUNT_TYPE=user
 * om integrationen inte har det påslaget.
 *
 * Nycklarna: access token gäller en timme, refresh token 45 dagar och går bara att använda en gång.
 * De sparas krypterade i fortnox_connection, som bara servern når (service role).
 */
const CLIENT_ID = process.env.FORTNOX_CLIENT_ID ?? "";
const CLIENT_SECRET = process.env.FORTNOX_CLIENT_SECRET ?? "";
// Går att peka om för test mot en låtsas-Fortnox
const AUTH_BASE = (process.env.FORTNOX_AUTH_URL ?? "https://apps.fortnox.se/oauth-v1").replace(/\/$/, "");
const API_BASE = (process.env.FORTNOX_API_URL ?? "https://api.fortnox.se/3").replace(/\/$/, "");

/** Nycklarna finns och servern kan spara kopplingen. */
export const fortnoxConfigured = Boolean(CLIENT_ID && CLIENT_SECRET) && serviceConfigured;

/** Fakturor, kunder (sök kundnummer), företagets namn, enheter/betalningsvillkor (settings) och artiklar. */
export const FORTNOX_SCOPES = ["companyinformation", "invoice", "customer", "settings", "article"];

export const fortnoxCallbackUrl = (origin: string) => `${origin}/api/fortnox/callback`;

export function fortnoxAuthUrl(origin: string, state: string) {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: fortnoxCallbackUrl(origin),
    scope: FORTNOX_SCOPES.join(" "),
    state,
    access_type: "offline",
    response_type: "code",
  });
  if (process.env.FORTNOX_ACCOUNT_TYPE !== "user") params.set("account_type", "service");
  return `${AUTH_BASE}/auth?${params}`;
}

/* ---------- Fel ---------- */

/** Ett fel från Fortnox, med ett meddelande som går att visa. `reconnect` = admin behöver koppla igen. */
export class FortnoxError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly code: number | null = null,
    readonly reconnect = false,
  ) {
    super(message);
    this.name = "FortnoxError";
  }
}

/** Fortnox felkoder som behöver förklaras bättre än Fortnox egen text. */
function explain(code: number | null, message: string): string {
  switch (code) {
    case 2000204:
    case 2000433:
      return "Kunden finns inte i Fortnox – kontrollera kundnumret";
    case 2001302:
    case 2000428:
      return "Artikeln finns inte i Fortnox – kontrollera artikelnumret under Fortnox-inställningarna";
    case 2001101:
      return "Företaget saknar Fortnox-licens för fakturering";
    case 2000663:
      return "Kopplingen saknar behörighet – koppla Fortnox igen";
    case 2001103:
      return "Fortnox API-licens saknas";
    default:
      return message || "Fortnox svarade med ett fel";
  }
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  // Nätverksfel och tidsgräns ger 504 = "svarar inte just nu". Kopplingen räknas då inte som utgången.
  const res = await safeFetch(`${AUTH_BASE}/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`,
    },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok && !json.error) json.error = `http_${res.status}`;
  return json;
}

export const exchangeFortnoxCode = (code: string, origin: string) =>
  tokenRequest({ grant_type: "authorization_code", code, redirect_uri: fortnoxCallbackUrl(origin) });

/** Gör refresh token ogiltig hos Fortnox (när admin kopplar från). */
export async function revokeFortnox(refreshToken: string) {
  await safeFetch(`${AUTH_BASE}/revoke`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`,
    },
    body: new URLSearchParams({ token_type_hint: "refresh_token", token: refreshToken }),
    cache: "no-store",
  });
}

/* ---------- Kopplingen i databasen ---------- */

type ConnectionRow = {
  access_token: string;
  refresh_token: string;
  expires_at: string;
  scope: string | null;
  company_name: string | null;
  organization_number: string | null;
  connected_by: string | null;
  connected_at: string;
  refresh_lock_until: string | null;
  last_error: string | null;
};

async function readConnection(): Promise<ConnectionRow | null> {
  const db = createServiceClient();
  const { data, error } = await db.from("fortnox_connection").select("*").eq("id", 1).maybeSingle();
  if (error) throw new FortnoxError("Fortnox-kopplingen kunde inte läsas");
  return (data as ConnectionRow | null) ?? null;
}

export type FortnoxStatus = {
  /** Nycklarna för Fortnox finns på servern */
  configured: boolean;
  connected: boolean;
  company_name: string | null;
  organization_number: string | null;
  connected_at: string | null;
  connected_by: string | null;
  /** Fortnox godtar inte längre kopplingen – admin behöver koppla igen */
  needs_reconnect: boolean;
};

/** Kopplingens läge, utan nycklarna. Kontrollera behörighet innan du visar det. */
export async function getFortnoxStatus(): Promise<FortnoxStatus> {
  const empty: FortnoxStatus = { configured: fortnoxConfigured, connected: false, company_name: null, organization_number: null, connected_at: null, connected_by: null, needs_reconnect: false };
  if (!fortnoxConfigured) return empty;
  const row = await readConnection().catch(() => null);
  if (!row) return empty;
  return {
    ...empty,
    connected: true,
    company_name: row.company_name,
    organization_number: row.organization_number,
    connected_at: row.connected_at,
    connected_by: row.connected_by,
    needs_reconnect: Boolean(row.last_error),
  };
}

/** Sparar en ny koppling (efter godkännande hos Fortnox). */
export async function saveFortnoxConnection(token: TokenResponse, info: { company_name: string | null; organization_number: string | null }, userId: string) {
  if (!token.access_token || !token.refresh_token) throw new FortnoxError("Fortnox skickade inga nycklar");
  const db = createServiceClient();
  const { error } = await db.from("fortnox_connection").upsert({
    id: 1,
    access_token: encryptSecret(token.access_token),
    refresh_token: encryptSecret(token.refresh_token),
    expires_at: new Date(Date.now() + (token.expires_in ?? 3600) * 1000).toISOString(),
    scope: token.scope ?? null,
    company_name: info.company_name,
    organization_number: info.organization_number,
    connected_by: userId,
    connected_at: new Date().toISOString(),
    refreshed_at: null,
    refresh_lock_until: null,
    last_error: null,
  });
  if (error) throw new FortnoxError("Kopplingen kunde inte sparas");
}

/** Kopplar från: gör nyckeln ogiltig hos Fortnox och tar bort den här. */
export async function deleteFortnoxConnection() {
  const row = await readConnection();
  if (row) await revokeFortnox(decryptSecret(row.refresh_token));
  const db = createServiceClient();
  await db.from("fortnox_connection").delete().eq("id", 1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * En giltig access token. Förnyas när den har mindre än en minut kvar. Bara en server förnyar åt
 * gången (refresh_lock_until) – de andra väntar och läser den nya nyckeln.
 */
async function accessToken(force = false): Promise<string> {
  if (!fortnoxConfigured) throw new FortnoxError("Fortnox är inte uppsatt");
  for (let attempt = 0; attempt < 20; attempt++) {
    const row = await readConnection();
    if (!row) throw new FortnoxError("Fortnox är inte kopplat", 0, null, true);
    if (row.last_error) throw new FortnoxError("Fortnox-kopplingen har gått ut – koppla Fortnox igen", 0, null, true);
    const fresh = new Date(row.expires_at).getTime() - Date.now() > 60_000;
    if (fresh && !force) return decryptSecret(row.access_token);

    // Försök ta låset för förnyelsen
    const db = createServiceClient();
    const now = new Date().toISOString();
    const { data: claimed } = await db
      .from("fortnox_connection")
      .update({ refresh_lock_until: new Date(Date.now() + 30_000).toISOString() })
      .eq("id", 1)
      .eq("refresh_token", row.refresh_token)
      .or(`refresh_lock_until.is.null,refresh_lock_until.lt.${now}`)
      .select("id");
    if (!claimed?.length) {
      // Någon annan förnyar just nu – vänta på den nya nyckeln
      await sleep(750);
      force = false;
      continue;
    }

    const token = await tokenRequest({ grant_type: "refresh_token", refresh_token: decryptSecret(row.refresh_token) });
    if (!token.access_token || !token.refresh_token) {
      const invalid = token.error === "invalid_grant" || token.error === "invalid_token" || token.error === "http_400" || token.error === "http_401";
      await db
        .from("fortnox_connection")
        .update({ refresh_lock_until: null, ...(invalid ? { last_error: token.error_description ?? token.error ?? "invalid_grant" } : {}) })
        .eq("id", 1)
        // Har admin hunnit koppla om under tiden ska den nya kopplingen inte märkas som trasig
        .eq("refresh_token", row.refresh_token);
      throw new FortnoxError(invalid ? "Fortnox-kopplingen har gått ut – koppla Fortnox igen" : "Fortnox svarar inte just nu – försök igen om en stund", 0, null, invalid);
    }
    // Den gamla nyckeln är förbrukad nu: går den nya inte att spara är kopplingen förlorad. Försök därför flera gånger.
    const next = {
      access_token: encryptSecret(token.access_token),
      refresh_token: encryptSecret(token.refresh_token),
      expires_at: new Date(Date.now() + (token.expires_in ?? 3600) * 1000).toISOString(),
      scope: token.scope ?? row.scope,
      refreshed_at: new Date().toISOString(),
      refresh_lock_until: null,
      last_error: null,
    };
    for (let i = 0; ; i++) {
      const { error } = await db.from("fortnox_connection").update(next).eq("id", 1).eq("refresh_token", row.refresh_token);
      if (!error) break;
      console.error("Fortnox: den nya nyckeln kunde inte sparas:", error.message);
      if (i >= 3) break;
      await sleep(300 * (i + 1));
    }
    return token.access_token;
  }
  throw new FortnoxError("Fortnox svarar inte just nu – försök igen om en stund");
}

/* ---------- Anrop ---------- */

type FortnoxErrorBody = { ErrorInformation?: Record<string, unknown> };

/**
 * Anrop mot Fortnox API. Väntar och försöker igen vid för många anrop (429, max 25 per 5 s),
 * och förnyar nyckeln en gång om Fortnox inte godtar den.
 */
export async function fortnoxFetch<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  let token = init.token ?? (await accessToken());
  let renewed = Boolean(init.token);
  for (let attempt = 0; attempt < 4; attempt++) {
    // 20 s: att skapa en faktura kan ta en stund. Bryts det hittar nästa försök fakturan via sin referens.
    const res = await safeFetch(`${API_BASE}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    }, 20_000);
    if (res.status === 504) throw new FortnoxError("Fortnox svarar inte just nu – försök igen om en stund", 504);
    if (res.status === 429) {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    const json = (await res.json().catch(() => ({}))) as T & FortnoxErrorBody;
    if (res.ok) return json;

    const info = json.ErrorInformation ?? {};
    const code = Number(info.code ?? info.Code ?? 0) || null;
    const message = String(info.message ?? info.Message ?? "");
    const authProblem = res.status === 401 || code === 2000310 || code === 2000311;
    if (authProblem && !renewed) {
      renewed = true;
      token = await accessToken(true);
      continue;
    }
    throw new FortnoxError(explain(code, message), res.status, code, authProblem);
  }
  throw new FortnoxError("Fortnox tar emot för många anrop just nu – försök igen om en stund", 429);
}

/* ---------- Resurser ---------- */

export async function fortnoxCompanyInfo(token: string): Promise<{ company_name: string | null; organization_number: string | null }> {
  const res = await fortnoxFetch<{ CompanyInformation?: { CompanyName?: string; OrganizationNumber?: string } }>("/companyinformation", { token });
  return { company_name: res.CompanyInformation?.CompanyName ?? null, organization_number: res.CompanyInformation?.OrganizationNumber ?? null };
}

export type FortnoxCustomer = { number: string; name: string; organisation_number: string | null; email: string | null; your_reference: string | null; active: boolean };

type CustomerDb = { CustomerNumber?: string; Name?: string; OrganisationNumber?: string; Email?: string; YourReference?: string; Active?: boolean };
const toCustomer = (c: CustomerDb): FortnoxCustomer => ({
  number: String(c.CustomerNumber ?? ""),
  name: c.Name ?? "",
  organisation_number: c.OrganisationNumber || null,
  email: c.Email || null,
  your_reference: c.YourReference || null,
  active: c.Active !== false,
});

/** Söker kunder på namn (eller kundnummer om sökordet är en siffra). */
export async function searchFortnoxCustomers(query: string): Promise<FortnoxCustomer[]> {
  const q = query.trim().slice(0, 60);
  const params = new URLSearchParams({ limit: "25", sortby: "name" });
  if (q) params.set(/^\d+$/.test(q) ? "customernumber" : "name", q);
  const res = await fortnoxFetch<{ Customers?: CustomerDb[] }>(`/customers?${params}`);
  return (res.Customers ?? []).map(toCustomer).filter((c) => c.number);
}

/** En kund, eller null om den inte finns. */
export async function getFortnoxCustomer(number: string): Promise<FortnoxCustomer | null> {
  try {
    const res = await fortnoxFetch<{ Customer?: CustomerDb }>(`/customers/${encodeURIComponent(number)}`);
    return res.Customer ? toCustomer(res.Customer) : null;
  } catch (e) {
    if (e instanceof FortnoxError && (e.status === 404 || e.code === 2000204 || e.code === 2000433)) return null;
    throw e;
  }
}

/** Enheter och betalningsvillkor som finns i Fortnox (koderna måste finnas för att få användas på fakturan). */
export async function fortnoxLookups(): Promise<{ units: string[]; terms: string[] }> {
  const [units, terms] = await Promise.all([
    fortnoxFetch<{ Units?: { Code?: string }[] }>("/units").catch(() => ({ Units: [] })),
    fortnoxFetch<{ TermsOfPayments?: { Code?: string }[] }>("/termsofpayments").catch(() => ({ TermsOfPayments: [] })),
  ]);
  return {
    units: (units.Units ?? []).map((u) => u.Code ?? "").filter(Boolean),
    terms: (terms.TermsOfPayments ?? []).map((t) => t.Code ?? "").filter(Boolean),
  };
}

/** Finns artikeln i Fortnox? */
export async function fortnoxArticleExists(number: string): Promise<boolean> {
  try {
    await fortnoxFetch(`/articles/${encodeURIComponent(number)}`);
    return true;
  } catch (e) {
    if (e instanceof FortnoxError && (e.status === 404 || e.code === 2001302 || e.code === 2000428)) return false;
    throw e;
  }
}

/** Fakturan som redan skapats från Hilltop (samma referens), så att den inte skapas två gånger. `net` = belopp före moms. */
export async function findFortnoxInvoice(reference: string): Promise<{ number: string; net: number | null } | null> {
  const res = await fortnoxFetch<{ Invoices?: { DocumentNumber?: string | number; ExternalInvoiceReference1?: string }[] }>(
    `/invoices?${new URLSearchParams({ externalinvoicereference1: reference, limit: "10" })}`,
  );
  const hit = (res.Invoices ?? []).find((i) => i.ExternalInvoiceReference1 === reference);
  if (hit?.DocumentNumber == null) return null;
  const number = String(hit.DocumentNumber);
  const full = await fortnoxFetch<{ Invoice?: { Net?: number | string } }>(`/invoices/${encodeURIComponent(number)}`);
  const net = Number(full.Invoice?.Net ?? NaN);
  return { number, net: Number.isFinite(net) ? net : null };
}

export async function createFortnoxInvoice(invoice: Record<string, unknown>): Promise<string> {
  const res = await fortnoxFetch<{ Invoice?: { DocumentNumber?: string | number } }>("/invoices", { method: "POST", body: { Invoice: invoice } });
  const nr = res.Invoice?.DocumentNumber;
  if (nr == null) throw new FortnoxError("Fortnox skickade inget fakturanummer");
  return String(nr);
}
