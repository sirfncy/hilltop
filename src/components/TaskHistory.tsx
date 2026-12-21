"use client";

import { History } from "lucide-react";
import { formatHours } from "@/lib/format";
import { dateLocale, type Locale } from "@/lib/i18n";
import { formatInTz } from "@/lib/timezone";
import type { Priority, TaskEvent } from "@/lib/types";
import { PRIORITY_LABEL } from "./TaskBits";
import { useLocale, useT } from "./LocaleProvider";
import { useTimeZone } from "./TimeZoneProvider";

type Tr = (text: string, vars?: Record<string, string | number>) => string;

/** En kalenderdag (YYYY-MM-DD) som "3 dec" – utan tidszon, så att den aldrig glider en dag. */
const day = (iso: string, locale: Locale) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short", timeZone: "UTC" });

const priority = (v: string | null, tr: Tr) => tr(PRIORITY_LABEL[(v === "urgent" ? "high" : v) as Priority] ?? v ?? "");
const hours = (v: string | null) => (v == null ? "" : formatHours(Number(v)));

/** Vad som hände, som en mening utan vem: "ändrade status från Att göra till Pågår". */
export function describeEvent(e: TaskEvent, tr: Tr, locale: Locale): string {
  const { old_value: from, new_value: to } = e;
  switch (e.field) {
    case "status":
      return tr("ändrade status från {from} till {to}", { from: tr(from ?? "–"), to: tr(to ?? "–") });
    case "assignee":
      if (!to) return tr("tog bort tilldelningen från {from}", { from: from ?? tr("Okänd") });
      if (!from) return tr("tilldelade {to}", { to });
      return tr("ändrade tilldelning från {from} till {to}", { from, to });
    case "priority":
      return tr("ändrade prioritet från {from} till {to}", { from: priority(from, tr), to: priority(to, tr) });
    case "due_date":
      if (!to) return tr("tog bort deadline");
      if (!from) return tr("satte deadline till {to}", { to: day(to, locale) });
      return tr("flyttade deadline från {from} till {to}", { from: day(from, locale), to: day(to, locale) });
    case "estimate":
      if (!to) return tr("tog bort estimatet");
      if (!from) return tr("satte estimat till {to}", { to: hours(to) });
      return tr("ändrade estimat från {from} till {to}", { from: hours(from), to: hours(to) });
    case "epic":
      if (!to) return tr("tog bort epic {from}", { from: from ?? "" });
      if (!from) return tr("lade till epic {to}", { to });
      return tr("bytte epic från {from} till {to}", { from, to });
    case "sprint":
      if (!to) return tr("flyttade från {from} till backloggen", { from: from ?? "" });
      if (!from) return tr("lade till i {to}", { to });
      return tr("flyttade från {from} till {to}", { from, to });
    case "backlog":
      return to === "true" ? tr("flyttade till backloggen") : tr("flyttade till brädet");
    case "title":
      return tr("ändrade titeln till ”{to}”", { to: to ?? "" });
    case "description":
      return tr("ändrade beskrivningen");
  }
}

/** En rad i ärendets aktivitet: liten ikon, vem, vad och när. Lågmäld så att kommentarerna syns mest. */
/** flush: utan indrag, när raderna står under en egen rubrik i stället för mellan kommentarskort. */
export function HistoryLine({ who, text, at, flush = false }: { who: string | null; text: string; at: string; flush?: boolean }) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = useLocale();
  return (
    <li className={`flex items-start gap-3 text-xs text-muted ${flush ? "" : "px-3.5"}`}>
      <span className="mt-px grid size-6 shrink-0 place-items-center rounded-full bg-subtle" aria-hidden>
        <History size={12} />
      </span>
      <p className="min-w-0 flex-1 py-1 leading-relaxed">
        <span className="font-medium text-ink-2">{who ?? tr("Hilltop")}</span> {text}
        <time className="ml-1.5 whitespace-nowrap" dateTime={at}>
          · {formatInTz(at, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, dateLocale(locale))}
        </time>
      </p>
    </li>
  );
}
