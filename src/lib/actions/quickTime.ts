"use server";

import { getCurrentProfile } from "@/lib/auth";
import { getCommentSuggestions, getProjectsWithTasks, getWeekTime, getWorkTypes, type ProjectWithTasks, type TimeSuggestion } from "@/lib/data/time";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { addDays, startOfWeek, toISODate } from "@/lib/week";
import { WORK_ROLE_DEFAULT_TYPE } from "@/lib/workTypes";
import type { WorkRole, WorkType } from "@/lib/types";

export type QuickTimeOptions = {
  /** Dagens datum i användarens tidszon (YYYY-MM-DD) – tiden registreras alltid på idag */
  todayISO: string;
  projects: ProjectWithTasks[];
  suggestions: TimeSuggestion[];
  workTypes: WorkType[];
  defaultWorkTypeId: string | null;
  /** Veckans dagar (mån–sön) med redan registrerade timmar – visas i skrivbordsappens fönster vid menyraden */
  week: { iso: string; hours: number }[];
};

/** Det som behövs för att registrera tid på idag från den flytande knappen. Hämtas när knappen trycks. */
export async function getQuickTimeOptions(): Promise<QuickTimeOptions> {
  const today = todayDateInTz(await getTimeZone());
  const todayISO = toISODate(today);
  const weekStart = startOfWeek(today);
  const [projects, workTypes, profile, entries] = await Promise.all([getProjectsWithTasks(), getWorkTypes(), getCurrentProfile(), getWeekTime(weekStart)]);
  const suggestions = (await getCommentSuggestions(weekStart, entries)).filter((s) => s.date === todayISO);
  const typeKey = profile?.work_role ? WORK_ROLE_DEFAULT_TYPE[profile.work_role as WorkRole] : null;
  const defaultWorkTypeId = typeKey ? (workTypes.find((w) => w.key === typeKey)?.id ?? null) : null;
  const week = Array.from({ length: 7 }, (_, i) => {
    const iso = toISODate(addDays(weekStart, i));
    return { iso, hours: entries.filter((e) => e.date === iso).reduce((sum, e) => sum + e.hours, 0) };
  });
  return { todayISO, projects, suggestions, workTypes, defaultWorkTypeId, week };
}
