"use client";

import { useEffect } from "react";
import { reloadIfStaleVersion } from "@/lib/staleVersion";
import { useRouter } from "next/navigation";
import { getReminderStatus } from "@/lib/actions/settings";
import { isWorkday } from "@/lib/holidays";
import { clockInTz, todayInTz } from "@/lib/timezone";
import { useTimeZone } from "./TimeZoneProvider";
import { useT } from "./LocaleProvider";

const storageKey = (date: string) => `hilltop-tidpaminnelse-${date}`;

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

/**
 * En enda påminnelse om tid: i slutet av arbetsdagen (vald tid), om dagens fulla tid inte är registrerad.
 * I appen syns den som ett kort i Inbox; här skickas den dessutom som en systemnotis (om användaren
 * tillåtit det), en gång per dag. Ingen egen ruta i hörnet.
 */
export function TimeReminder() {
  const router = useRouter();
  const tz = useTimeZone();
  const tr = useT();

  useEffect(() => {
    let settings: { enabled: boolean; time: string } | null = null;
    let busy = false;

    const check = async () => {
      if (busy) return;
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const today = todayInTz(tz);
      if (!isWorkday(today)) return; // helg eller röd dag
      if (settings && !settings.enabled) return;
      const key = storageKey(today);
      if (alreadyShown(key)) return;
      if (settings && clockInTz(new Date(), tz) < settings.time) return;

      busy = true;
      try {
        const status = await getReminderStatus(today);
        settings = { enabled: status.enabled, time: status.time };
        if (!status.enabled || clockInTz(new Date(), tz) < status.time) return;
        markShown(key);
        if (status.logged >= status.required) return;
        const n = new Notification(tr("Dags att registrera tid"), {
          body: tr("Du har registrerat {logged} av {required} timmar idag.", { logged: fmt(status.logged), required: fmt(status.required) }),
          tag: key,
        });
        n.onclick = () => {
          window.focus();
          router.push("/tidrapportering");
        };
      } catch (e) {
        // Fliken är från en äldre version: ladda om. Annars utloggad eller nätverksfel – försök igen nästa minut.
        reloadIfStaleVersion(e);
      } finally {
        busy = false;
      }
    };

    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [router, tz, tr]);

  return null;
}

function fmt(h: number) {
  return String(Math.round(h * 100) / 100).replace(".", ",");
}
