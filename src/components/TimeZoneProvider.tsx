"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { setTimeZone } from "@/lib/actions/timezone";
import { DEFAULT_TZ } from "@/lib/timezone";

const TimeZoneContext = createContext<string>(DEFAULT_TZ);

/** Användarens tidszon i klientkomponenter – samma på servern och i webbläsaren. */
export const useTimeZone = () => useContext(TimeZoneContext);

/**
 * Ger alla sidor användarens tidszon. Om webbläsaren står i en annan zon än
 * den som är sparad (t.ex. första inloggningen från Pakistan) sparas den nya.
 */
export function TimeZoneProvider({ timeZone, sync = true, children }: { timeZone: string; sync?: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const tried = useRef(false);

  useEffect(() => {
    if (!sync || tried.current) return;
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!browserTz || browserTz === timeZone) return;
    tried.current = true;
    setTimeZone(browserTz).then((res) => {
      if (!res.error) router.refresh();
    });
  }, [timeZone, sync, router]);

  return <TimeZoneContext.Provider value={timeZone}>{children}</TimeZoneContext.Provider>;
}
