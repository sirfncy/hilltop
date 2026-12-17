"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { getNewNotifications } from "@/lib/actions/notifications";
import { getReminderStatus } from "@/lib/actions/settings";
import { desktopNotify, isDesktopApp, setDesktopToday } from "@/lib/desktop";
import { TIME_SAVED_EVENT } from "@/lib/timeSaved";
import { todayInTz } from "@/lib/timezone";
import { useTimeZone } from "./TimeZoneProvider";
import { useT } from "./LocaleProvider";

const CURSOR_KEY = "hilltop-app-notiser-sedan";
const fmt = (h: number) => String(Math.round(h * 100) / 100).replace(".", ",");

declare global {
  interface Window {
    /** Appens meny och notiser navigerar via denna (snabbt, utan att ladda om sidan) */
    __hilltopGo?: (path: string) => void;
  }
}

/**
 * Bara i skrivbordsappen (gör ingenting i webbläsaren):
 * - nya notiser i Inbox (omnämnanden, kommentarer, tilldelningar …) blir systemnotiser – kollas varje minut
 * - dagens timmar syns i menyraden ("6,5 h") – uppdateras när tid sparas och var femte minut
 * - appens meny och notiser kan byta sida direkt (window.__hilltopGo)
 */
export function DesktopBridge({ customer = false }: { customer?: boolean }) {
  const router = useRouter();
  const tz = useTimeZone();
  const tr = useT();
  // Senaste texterna utan att starta om timrarna när språket byts
  const trRef = useRef(tr);
  useEffect(() => {
    trRef.current = tr;
  }, [tr]);

  useEffect(() => {
    if (!isDesktopApp()) return;
    window.__hilltopGo = (path) => router.push(path);
    return () => {
      delete window.__hilltopGo;
    };
  }, [router]);

  // Nya notiser → systemnotiser
  useEffect(() => {
    if (!isDesktopApp()) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const { items, cursor } = await getNewNotifications(localStorage.getItem(CURSOR_KEY));
        localStorage.setItem(CURSOR_KEY, cursor);
        if (items.length > 3) {
          desktopNotify(trRef.current("{n} nya i Inbox", { n: items.length }), items.slice(0, 3).map((i) => i.title).join(" · "));
        } else for (const i of items) desktopNotify(i.title, i.body ?? "");
      } catch {
        /* utloggad eller nätverksfel – försök igen nästa minut */
      } finally {
        busy = false;
      }
    };
    void check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, []);

  // Dagens timmar i menyraden
  useEffect(() => {
    if (!isDesktopApp() || customer) return;
    const update = async () => {
      try {
        const s = await getReminderStatus(todayInTz(tz));
        setDesktopToday(`${fmt(s.logged)} h`, trRef.current("Idag: {logged} av {required} h", { logged: fmt(s.logged), required: fmt(s.required) }));
      } catch {
        /* försök igen vid nästa tillfälle */
      }
    };
    void update();
    const timer = setInterval(update, 5 * 60_000);
    window.addEventListener(TIME_SAVED_EVENT, update);
    return () => {
      clearInterval(timer);
      window.removeEventListener(TIME_SAVED_EVENT, update);
    };
  }, [customer, tz]);

  return null;
}
