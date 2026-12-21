import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { getQuickTimeOptions } from "@/lib/actions/quickTime";
import { getLocale } from "@/lib/locale";
import { getTimeZone } from "@/lib/timezone-server";
import { LocaleProvider } from "@/components/LocaleProvider";
import { TimeZoneProvider } from "@/components/TimeZoneProvider";
import { QuickWindow } from "./QuickWindow";
import { WeekGoalConfetti } from "@/components/WeekGoalConfetti";

export const metadata: Metadata = { title: "Lägg till tid · Hilltop" };

/**
 * Innehållet i skrivbordsappens lilla fönster vid menyraden (klick på Hilltop-ikonen uppe till höger):
 * snabbfältet för tid, veckans timmar per dag och totalen. Ingen meny eller verktygsrad.
 */
export default function QuickTimePage() {
  return (
    <Suspense fallback={null}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  await connection(); // inloggningen läses per besök, inte vid bygget
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.user_type === "kund") redirect("/"); // kunder rapporterar ingen tid
  const [options, locale, timeZone] = await Promise.all([getQuickTimeOptions(), getLocale(), getTimeZone()]);
  return (
    <LocaleProvider locale={locale}>
      {/* Appens fönster är genomskinligt – bara kortet ska synas, inte sidans bakgrund */}
      <style>{"html, body { background: transparent !important; }"}</style>
      <TimeZoneProvider timeZone={timeZone} sync={false}>
        <QuickWindow initial={options} />
        {/* Konfetti här med när veckans tid är registrerad, precis som i webben */}
        <WeekGoalConfetti scope="quick-" />
      </TimeZoneProvider>
    </LocaleProvider>
  );
}
