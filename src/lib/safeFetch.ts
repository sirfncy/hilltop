/**
 * Anrop till andra tjänster (Google, Fortnox, Postmark, Claude) med tidsgräns, så att en tjänst som inte
 * svarar aldrig får en sida eller knapp i Hilltop att stå och vänta.
 */
export function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 10_000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
}

/** Som ovan, men nätverksfel och för långsamma svar blir ett vanligt misslyckat svar (504) i stället för ett kastat fel. */
export async function safeFetch(url: string, init: RequestInit = {}, ms = 10_000): Promise<Response> {
  try {
    return await fetchWithTimeout(url, init, ms);
  } catch (e) {
    console.error("safeFetch:", new URL(url).host, e instanceof Error ? e.name : "okänt fel");
    return new Response(null, { status: 504 });
  }
}
