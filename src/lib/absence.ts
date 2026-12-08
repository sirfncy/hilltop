/** Typer och etiketter för ledighet/VAB – delas mellan server och klient. */

import type { Locale } from "@/lib/i18n";

export type AbsenceKind = "semester" | "ledighet" | "foraldraledighet" | "vab" | "sjuk";
export type AbsenceStatus = "pending" | "approved" | "rejected";

export const ABSENCE_LABEL: Record<AbsenceKind, string> = {
  semester: "Semester",
  ledighet: "Ledighet",
  foraldraledighet: "Föräldra\u00ADledighet", // mjukt bindestreck: bryts som "Föräldra-/ledighet" när det är trångt
  vab: "VAB",
  sjuk: "Sjuk",
};

/** Färg per sort, så frånvaron syns tydligt i veckan. */
export const ABSENCE_STYLE: Record<AbsenceKind, string> = {
  semester: "bg-epic-yellow-bg text-epic-yellow-fg",
  ledighet: "bg-epic-blue-bg text-epic-blue-fg",
  foraldraledighet: "bg-epic-purple-bg text-epic-purple-fg",
  vab: "bg-epic-orange-bg text-epic-orange-fg",
  sjuk: "bg-epic-red-bg text-epic-red-fg",
};

export const ABSENCE_DOT: Record<AbsenceKind, string> = {
  semester: "bg-epic-yellow-dot",
  ledighet: "bg-epic-blue-dot",
  foraldraledighet: "bg-epic-purple-dot",
  vab: "bg-epic-orange-dot",
  sjuk: "bg-epic-red-dot",
};

/** Semester i nuvarande period: totalt, använt (väntande + godkänt) och kvar – i dagar. */
export type VacationBalance = { total: number; used: number; remaining: number; periodStart: string; periodEnd: string };

export const DEFAULT_VACATION_MONTH = 4;

/** Semesterperioden som innehåller dagen: från den 1:a i startmånaden till dagen före samma datum året efter. */
export function vacationPeriod(todayISO: string, startMonth: number): { start: string; end: string } {
  const y = Number(todayISO.slice(0, 4));
  const m = Number(todayISO.slice(5, 7));
  const sy = m < startMonth ? y - 1 : y;
  const mm = String(startMonth).padStart(2, "0");
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const ey = startMonth === 1 ? sy : sy + 1;
  const endDay = new Date(ey, endMonth, 0).getDate(); // sista dagen i månaden före startmånaden
  return { start: `${sy}-${mm}-01`, end: `${ey}-${String(endMonth).padStart(2, "0")}-${endDay}` };
}

/** "1 april 2026" / "1 April 2026" */
export const longDate = (iso: string, locale: Locale = "sv") =>
  `${Number(iso.slice(8, 10))} ${monthNames(locale)[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export const MONTH_NAMES = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
const MONTH_NAMES_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Månadsnamn på valt språk. */
export const monthNames = (locale: Locale) => (locale === "en" ? MONTH_NAMES_EN : MONTH_NAMES);

export const ABSENCE_STATUS_LABEL: Record<AbsenceStatus, string> = {
  pending: "Väntar",
  approved: "Godkänd",
  rejected: "Nekad",
};

export type Absence = {
  id: string;
  kind: AbsenceKind;
  start_date: string;
  end_date: string;
  /** null = hela dagar */
  hours_per_day: number | null;
  note: string | null;
  status: AbsenceStatus;
  /** Vem som ansökt – bara ifylld i listan att besluta om */
  person?: string | null;
};

