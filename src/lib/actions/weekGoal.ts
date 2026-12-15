"use server";

import { getWeekTime } from "@/lib/data/time";
import { getMyAbsence } from "@/lib/data/absence";
import { getHalfDayBeforeHoliday, getWeeklyHours } from "@/lib/settings";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { startOfWeek, toISODate } from "@/lib/week";
import { weekDayGoals, weekTarget } from "@/lib/weekGoal";

export type WeekGoalStatus = { week: string; total: number; target: number };

/**
 * Hur mycket tid du har registrerat veckan jämfört med målet – används för konfettin när målet nås.
 * `date` (YYYY-MM-DD) väljer vecka; utan värde din nuvarande vecka.
 */
export async function getWeekGoalStatus(date?: string): Promise<WeekGoalStatus> {
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00`) : todayDateInTz(await getTimeZone());
  const weekStart = startOfWeek(day);
  const [entries, absence, weeklyHours, halfEve] = await Promise.all([
    getWeekTime(weekStart),
    getMyAbsence(weekStart, weekStart.getFullYear()),
    getWeeklyHours(),
    getHalfDayBeforeHoliday(),
  ]);
  const goals = weekDayGoals(weekStart, weeklyHours / 5, absence.week, halfEve);
  return {
    week: toISODate(weekStart),
    total: entries.reduce((s, e) => s + e.hours, 0),
    target: weekTarget(weeklyHours, goals),
  };
}
