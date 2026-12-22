"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { SoonMeet } from "@/lib/actions/meetings";
import { setInboxUnread } from "@/lib/inboxUnreadStore";
import { read } from "@/lib/read";
import { useT } from "./LocaleProvider";
import { systemNotify } from "@/lib/desktop";

const key = (id: string) => `hilltop-meet-${id}`;
const CHECKED = "hilltop-meet-kollat";
const EVERY_MS = 5 * 60_000;
const BEFORE_MS = 10 * 60_000;

/**
 * Tio minuter före ett digitalt möte dyker ett kort upp i Inbox med en knapp till Meet-länken.
 * Kalendern kollas var femte minut (av en flik i taget) och notisen ställs in på rätt minut. När mötet blir
 * aktuellt laddas sidan om i bakgrunden (så att kortet och pricken vid Inbox syns) och en systemnotis skickas
 * om användaren tillåtit det.
 */
export function MeetReminder() {
  const router = useRouter();
  const tr = useT();

  useEffect(() => {
    let busy = false;
    let announceTimer: ReturnType<typeof setTimeout> | undefined;
    const announce = (meet: SoonMeet) => {
      try {
        if (localStorage.getItem(key(meet.id)) === "1") return;
        localStorage.setItem(key(meet.id), "1");
      } catch {
        /* privat läge – kortet kan då annonseras igen vid omladdning */
      }
      setInboxUnread(1);
      router.refresh();
      // I appen öppnar klicket Inbox (där Meet-knappen finns), i webbläsaren Meet direkt
      systemNotify(meet.title || tr("Möte"), tr("Börjar snart – klicka för att öppna Meet."), {
        path: "/inbox",
        onClick: () => window.open(meet.link, "_blank", "noopener"),
      });
    };
    const check = async (first = false) => {
      if (busy) return;
      // Har en annan flik nyss kollat räcker det
      try {
        if (!first && Date.now() - Number(localStorage.getItem(CHECKED) ?? 0) < EVERY_MS - 15_000) return;
        localStorage.setItem(CHECKED, String(Date.now()));
      } catch {
        /* privat läge – då kollar varje flik själv */
      }
      busy = true;
      try {
        const meet = await read("nextMeet");
        clearTimeout(announceTimer);
        if (meet) announceTimer = setTimeout(() => announce(meet), Math.max(0, Date.parse(meet.start) - BEFORE_MS - Date.now()));
      } catch {
        /* utloggad eller nätverksfel – försök igen om fem minuter */
      } finally {
        busy = false;
      }
    };
    check(true);
    const timer = setInterval(() => check(), EVERY_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(announceTimer);
    };
  }, [router, tr]);

  return null;
}
