"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { nextMeet } from "@/lib/actions/meetings";
import { setInboxUnread } from "@/lib/inboxUnreadStore";
import { reloadIfStaleVersion } from "@/lib/staleVersion";
import { useT } from "./LocaleProvider";

const key = (id: string) => `hilltop-meet-${id}`;

/**
 * Tio minuter före ett digitalt möte dyker ett kort upp i Inbox med en knapp till Meet-länken.
 * Här kollas det en gång i minuten; när ett möte blir aktuellt laddas sidan om i bakgrunden (så att
 * kortet och pricken vid Inbox syns) och en systemnotis skickas om användaren tillåtit det.
 */
export function MeetReminder() {
  const router = useRouter();
  const tr = useT();

  useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const meet = await nextMeet();
        if (!meet) return;
        try {
          if (localStorage.getItem(key(meet.id)) === "1") return;
          localStorage.setItem(key(meet.id), "1");
        } catch {
          /* privat läge – kortet kan då annonseras igen vid omladdning */
        }
        setInboxUnread(1);
        router.refresh();
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          const n = new Notification(meet.title || tr("Möte"), { body: tr("Börjar snart – klicka för att öppna Meet."), tag: meet.id });
          n.onclick = () => {
            window.open(meet.link, "_blank", "noopener");
            n.close();
          };
        }
      } catch (e) {
        reloadIfStaleVersion(e);
      } finally {
        busy = false;
      }
    };
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [router, tr]);

  return null;
}
