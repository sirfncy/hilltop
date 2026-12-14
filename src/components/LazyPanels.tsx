"use client";

import dynamic from "next/dynamic";

/**
 * Tunga paneler som bara behövs när man öppnar dem. De laddas i en egen bit kod i stället för
 * att följa med varje sida, så att sidorna blir snabbare att öppna. När webbläsaren har en
 * ledig stund hämtas de ändå i förväg, så att panelen öppnas direkt när man väl klickar.
 */
const loadTaskPanel = () => import("./TaskPanel");
const loadTimeEntryPanel = () => import("@/app/(app)/tidrapportering/TimeEntryPanel");

export const TaskPanel = dynamic(() => loadTaskPanel().then((m) => m.TaskPanel), { ssr: false });
export const TimeEntryPanel = dynamic(() => loadTimeEntryPanel().then((m) => m.TimeEntryPanel), { ssr: false });

if (typeof window !== "undefined") {
  const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
  idle(() => {
    loadTaskPanel();
    loadTimeEntryPanel();
  });
}
