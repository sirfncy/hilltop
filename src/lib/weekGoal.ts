import type { Absence } from "@/lib/absence";
import { holidayName, isHolidayEve } from "@/lib/holidays";
import { addDays, toISODate } from "@/lib/week";

export type DayGoal = {
  iso: string;
  weekend: boolean;
  /** Röd dag (t.ex. "Juldagen") */
  holiday: string | null;
  /** Röd dag på en vardag fylls i med en hel arbetsdag */
  holidayHours: number;
  /** Ledig halvdag innan röd dag (0 om inställningen är av) */
  eveHours: number;
  /** Frånvaro som gäller dagen (även ansökningar som väntar) */
  away: Absence[];
  /** Godkänd frånvaro som sänker dagens mål */
  awayHours: number;
};

/**
 * Veckans sju dagar med det som sänker målet: röda dagar, halvdag innan röd dag och godkänd frånvaro.
 * Samma regler som flexsaldot, så "över/under" och konfettin stämmer med flexen.
 */
export function weekDayGoals(weekStart: Date, dailyHours: number, absenceWeek: Absence[], halfDayBeforeHoliday: boolean): DayGoal[] {
  return Array.from({ length: 7 }, (_, i) => {
    const iso = toISODate(addDays(weekStart, i));
    const weekend = i >= 5;
    const holiday = holidayName(iso);
    // Röd dag: ingen tid behövs, så frånvaro räknas inte heller
    const away = weekend || holiday ? [] : absenceWeek.filter((a) => a.start_date <= iso && a.end_date >= iso);
    const eveHours = halfDayBeforeHoliday && !weekend && isHolidayEve(iso) ? dailyHours / 2 : 0;
    const awayHours = Math.min(
      dailyHours - eveHours,
      away.filter((a) => a.status === "approved").reduce((s, a) => s + (a.hours_per_day ?? dailyHours), 0),
    );
    return { iso, weekend, holiday, holidayHours: holiday && !weekend ? dailyHours : 0, eveHours, away, awayHours };
  });
}

/** Hur mycket tid som ska registreras veckan: arbetstiden minus röda dagar och godkänd frånvaro. */
export function weekTarget(weeklyHours: number, days: DayGoal[]): number {
  const off = days.reduce((s, d) => s + d.awayHours + d.holidayHours + d.eveHours, 0);
  return Math.max(0, weeklyHours - off);
}
