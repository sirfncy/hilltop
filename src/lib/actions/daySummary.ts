"use server";

import { summarizeMyDay } from "@/lib/daySummary";

/** Claudes kommentar om vad du gjort en dag (ingen tid sparas). */
export async function getDaySummary(dateISO: string) {
  return summarizeMyDay(dateISO);
}
