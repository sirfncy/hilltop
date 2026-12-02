"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, X } from "lucide-react";
import { getReminderStatus } from "@/lib/actions/settings";

const pad = (n: number) => String(n).padStart(2, "0");
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const nowHHMM = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const storageKey = (date: string) => `hilltop-tidpaminnelse-${date}`;

function alreadyShown(date: string) {
  try {
    return localStorage.getItem(storageKey(date)) === "1";
  } catch {
    return false;
  }
}
function markShown(date: string) {
  try {
    localStorage.setItem(storageKey(date), "1");
  } catch {
    /* privat läge – då kan påminnelsen visas igen vid omladdning */
  }
}

/**
 * Påminner om att registrera tid i slutet av dagen.
 * Kollar en gång i minuten medan Hilltop är öppet. Går ut vardagar efter vald tid,
 * en gång per dag, och bara om man har registrerat mindre än dagens arbetstid.
 */
export function TimeReminder() {
  const [reminder, setReminder] = useState<{ logged: number; required: number } | null>(null);
  const router = useRouter();

  useEffect(() => {
    let settings: { enabled: boolean; time: string } | null = null;
    let busy = false;

    const check = async () => {
      if (busy) return;
      const date = todayISO();
      const day = new Date().getDay();
      if (day === 0 || day === 6 || alreadyShown(date)) return;
      if (settings && (!settings.enabled || nowHHMM() < settings.time)) return;

      busy = true;
      try {
        const status = await getReminderStatus(date);
        settings = { enabled: status.enabled, time: status.time };
        if (!status.enabled || nowHHMM() < status.time) return;
        markShown(date);
        if (status.logged >= status.required) return;

        setReminder({ logged: status.logged, required: status.required });
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          const n = new Notification("Dags att registrera tid", {
            body: `Du har registrerat ${fmt(status.logged)} av ${fmt(status.required)} idag.`,
            tag: storageKey(date),
          });
          n.onclick = () => {
            window.focus();
            router.push("/tidrapportering");
          };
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
  }, [router]);

  if (!reminder) return null;
  return (
    <div
      role="status"
      className="fixed bottom-5 right-5 z-50 flex w-80 items-start gap-3 rounded-xl border border-line bg-surface p-4 shadow-xl"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sun-100 text-sun-900">
        <Clock size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">Dags att registrera tid</p>
        <p className="mt-0.5 text-sm text-muted">
          Du har registrerat {fmt(reminder.logged)} av {fmt(reminder.required)} idag.
        </p>
        <Link
          href="/tidrapportering"
          onClick={() => setReminder(null)}
          className="mt-3 inline-flex rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover"
        >
          Registrera tid
        </Link>
      </div>
      <button type="button" onClick={() => setReminder(null)} aria-label="Stäng påminnelsen" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
        <X size={16} />
      </button>
    </div>
  );
}

function fmt(h: number) {
  return `${String(Math.round(h * 100) / 100).replace(".", ",")} h`;
}
