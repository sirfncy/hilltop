/**
 * Tidszoner – teamet finns i Sverige (Europe/Stockholm) och Pakistan (Asia/Karachi).
 *
 * Regel:
 * - Exakta tidpunkter (möten, kommentarer, notiser) sparas som UTC (timestamptz)
 *   och visas i användarens tidszon med formatInTz/clockInTz/dateInTz.
 * - Rena kalenderdagar (tidrapportering, frånvaro, allokering) sparas som
 *   "YYYY-MM-DD" utifrån användarens LOKALA datum (todayInTz). Sådana datum
 *   tidszonsräknas aldrig – de är samma dag för alla.
 *
 * Fungerar både på servern och i webbläsaren.
 */

export const DEFAULT_TZ = "Europe/Stockholm";

/** Tidszoner vi visar i inställningarna. Andra giltiga IANA-zoner fungerar också. */
export const TEAM_TIME_ZONES = [
  { id: "Europe/Stockholm", label: "Sverige (Stockholm)" },
  { id: "Asia/Karachi", label: "Pakistan (Karachi)" },
] as const;

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const safeTz = (tz: string | null | undefined) => (isValidTimeZone(tz) ? tz : DEFAULT_TZ);

const toDate = (at: Date | string | number) => (at instanceof Date ? at : new Date(at));

/** Kalenderdag (YYYY-MM-DD) som en tidpunkt infaller på i en tidszon. */
export function dateInTz(at: Date | string | number, tz: string) {
  return toDate(at).toLocaleDateString("sv-SE", { timeZone: safeTz(tz) });
}

/** Dagens datum (YYYY-MM-DD) i användarens tidszon, plus ett antal dagar. */
export function todayInTz(tz: string, plusDays = 0) {
  const today = dateInTz(new Date(), tz);
  return plusDays ? shiftISODate(today, plusDays) : today;
}

/**
 * Dagens datum som Date-objekt för kalenderräkning (startOfWeek, addDays, toISODate).
 * Satt till kl 12 i serverns/webbläsarens egen zon så att den aldrig glider en dag.
 */
export function todayDateInTz(tz: string) {
  return new Date(`${todayInTz(tz)}T12:00:00`);
}

/** Flytta ett rent datum ett antal dagar (utan tidszonsräkning). */
export function shiftISODate(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Klockslag "HH:MM" för en tidpunkt i en tidszon. */
export function clockInTz(at: Date | string | number, tz: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: safeTz(tz), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(toDate(at));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("hour")}:${get("minute")}`;
}

/** Formatera en tidpunkt i en tidszon (svensk stil). */
export function formatInTz(at: Date | string | number, tz: string, options: Intl.DateTimeFormatOptions, locale = "sv-SE") {
  return toDate(at).toLocaleString(locale, { ...options, timeZone: safeTz(tz) });
}

/** Hur många minuter tidszonen ligger före UTC vid en viss tidpunkt. */
function offsetMinutes(at: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz(tz), hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/**
 * Lokal dag + klockslag i en tidszon → exakt tidpunkt (UTC, ISO).
 * T.ex. ("2026-12-07", "09:00", "Asia/Karachi") → "2026-12-07T04:00:00.000Z".
 */
export function zonedToUtc(date: string, time: string, tz: string) {
  const [h, m] = time.split(":").map(Number);
  const guess = new Date(`${date}T${String(h).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}:00Z`);
  // Två varv hanterar sommartidsskiften korrekt
  let utc = guess.getTime() - offsetMinutes(guess, tz) * 60_000;
  utc = guess.getTime() - offsetMinutes(new Date(utc), tz) * 60_000;
  return new Date(utc).toISOString();
}

/** Start (inklusive) och slut (exklusive) för en lokal kalenderdag, som UTC-tidpunkter. */
export function dayRangeUtc(date: string, tz: string) {
  return { from: zonedToUtc(date, "00:00", tz), to: zonedToUtc(shiftISODate(date, 1), "00:00", tz) };
}
