"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, X } from "lucide-react";
import { getReminderStatus } from "@/lib/actions/settings";
import { isWorkday } from "@/lib/holidays";
import { clockInTz, todayDateInTz, todayInTz } from "@/lib/timezone";
import { useTimeZone } from "./TimeZoneProvider";
import { useLocale, useT } from "./LocaleProvider";
import { dateLocale } from "@/lib/i18n";

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Klockan just nu i användarens tidszon. */
const nowHHMM = (tz: string) => clockInTz(new Date(), tz);
/** Förra arbetsdagen (i användarens tidszon): igår, eller fredag om det är måndag. Röda dagar hoppas över. */
const previousWorkday = (tz: string) => {
  const d = todayDateInTz(tz);
  do d.setDate(d.getDate() - 1);
  while (!isWorkday(isoOf(d)));
  return d;
};
const MORNING = "08:00";
const storageKey = (kind: "kvall" | "morgon", date: string) => (kind === "kvall" ? `hilltop-tidpaminnelse-${date}` : `hilltop-tidpaminnelse-morgon-${date}`);

function alreadyShown(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function markShown(key: string) {
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* privat läge – då kan påminnelsen visas igen vid omladdning */
  }
}

type Reminder = { kind: "kvall" | "morgon"; logged: number; required: number; dayLabel: string };

/**
 * Påminner om att registrera tid:
 *  · i slutet av dagen (vald tid), om dagens tid inte är registrerad
 *  · morgonen efter kl. 8, om förra arbetsdagens tid fortfarande saknas
 * Kollar en gång i minuten medan Hilltop är öppet, vardagar, en gång per påminnelse.
 */
export function TimeReminder() {
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const router = useRouter();
  const tz = useTimeZone();
  const tr = useT();
  const locale = useLocale();

  useEffect(() => {
    let settings: { enabled: boolean; time: string } | null = null;
    let busy = false;

    const show = (r: Reminder, key: string) => {
      setReminder(r);
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        const n = new Notification(r.kind === "morgon" ? tr("Tid saknas för {day}", { day: r.dayLabel }) : tr("Dags att registrera tid"), {
          body: tr("Du har registrerat {logged} av {required} {day}.", { logged: fmt(r.logged), required: fmt(r.required), day: r.dayLabel }),
          tag: key,
        });
        n.onclick = () => {
          window.focus();
          router.push("/tidrapportering");
        };
      }
    };

    const check = async () => {
      if (busy) return;
      const today = todayInTz(tz);
      if (!isWorkday(today)) return; // helg eller röd dag
      if (settings && !settings.enabled) return;
      const time = nowHHMM(tz);
      const now = todayDateInTz(tz);
      const prev = previousWorkday(tz);
      const morningKey = storageKey("morgon", isoOf(prev));
      const eveningKey = storageKey("kvall", today);
      const morningDue = time >= MORNING && !alreadyShown(morningKey);
      const eveningDue = !alreadyShown(eveningKey) && (!settings || time >= settings.time);
      if (!morningDue && !eveningDue) return;

      busy = true;
      try {
        if (morningDue) {
          const status = await getReminderStatus(isoOf(prev));
          settings = { enabled: status.enabled, time: status.time };
          if (!status.enabled) return;
          markShown(morningKey);
          if (status.logged < status.required) {
            const daysBack = Math.round((now.getTime() - prev.getTime()) / 86_400_000);
            const dayLabel = daysBack <= 1 ? tr("igår") : tr("i {day}s", { day: prev.toLocaleDateString(dateLocale(locale), { weekday: "long" }) });
            return show({ kind: "morgon", logged: status.logged, required: status.required, dayLabel }, morningKey);
          }
        }
        if (eveningDue) {
          const status = await getReminderStatus(today);
          settings = { enabled: status.enabled, time: status.time };
          if (!status.enabled || nowHHMM(tz) < status.time) return;
          markShown(eveningKey);
          if (status.logged < status.required) show({ kind: "kvall", logged: status.logged, required: status.required, dayLabel: tr("idag") }, eveningKey);
        }
      } catch {
        /* utloggad eller nätverksfel – försök igen nästa minut */
      } finally {
        busy = false;
      }
    };

    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [router, tz, tr, locale]);

  if (!reminder) return null;
  const href = reminder.kind === "morgon" ? `/tidrapportering?vecka=${isoOf(previousWorkday(tz))}` : "/tidrapportering";
  return (
    <div role="status" className="fixed bottom-24 right-5 z-50 flex w-80 items-start gap-3 rounded-xl border border-line bg-surface p-4 shadow-xl">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sun-100 text-sun-900">
        <Clock size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{reminder.kind === "morgon" ? tr("Tid saknas för {day}", { day: reminder.dayLabel }) : tr("Dags att registrera tid")}</p>
        <p className="mt-0.5 text-sm text-muted">
          {tr("Du har registrerat {logged} av {required} {day}.", { logged: fmt(reminder.logged), required: fmt(reminder.required), day: reminder.dayLabel })}
        </p>
        <Link
          href={href}
          onClick={() => setReminder(null)}
          className="mt-3 inline-flex rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover"
        >
          {tr("Registrera tid")}
        </Link>
      </div>
      <button type="button" onClick={() => setReminder(null)} aria-label={tr("Stäng påminnelsen")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
        <X size={16} />
      </button>
    </div>
  );
}

function fmt(h: number) {
  return `${String(Math.round(h * 100) / 100).replace(".", ",")} h`;
}
