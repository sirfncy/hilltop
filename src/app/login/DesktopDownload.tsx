"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { isDesktopApp, MAC_DOWNLOAD, WINDOWS_DOWNLOAD } from "@/lib/desktop";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";

/**
 * Länk till appen under inloggningen. Den egna datorns version är knappen, den andra finns som en
 * liten länk under (t.ex. för att skicka vidare till en kollega). Inte inne i appen själv.
 */
export function DesktopDownload() {
  const locale = useClientLocale();
  const [system, setSystem] = useState<"mac" | "windows" | "other" | null>(null);
  useEffect(() => {
    if (isDesktopApp()) return;
    const ua = navigator.userAgent;
    // iPad säger sig också vara en Mac, men har pekskärm
    const mac = /Macintosh|Mac OS X/.test(ua) && navigator.maxTouchPoints <= 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- webbläsaren är bara känd i klienten
    setSystem(mac ? "mac" : /Windows NT/.test(ua) ? "windows" : "other");
  }, []);
  if (!system) return null;
  const mac = { ...MAC_DOWNLOAD, label: t(locale, "Ladda ner Hilltop för Mac"), short: t(locale, "Mac") };
  const win = { ...WINDOWS_DOWNLOAD, label: t(locale, "Ladda ner Hilltop för Windows"), short: t(locale, "Windows") };
  const main = system === "mac" ? mac : system === "windows" ? win : null;
  const others = main ? [main === mac ? win : mac] : [mac, win];
  const link = "rounded underline-offset-2 hover:text-ink hover:underline";
  return (
    <div className="mt-6 flex flex-col items-center gap-2">
      {main && (
        <a
          href={main.href}
          download
          className="flex h-[38px] w-fit items-center gap-2 rounded-full bg-surface/70 px-4 text-sm font-medium text-ink-2 shadow-sm transition-colors hover:bg-surface hover:text-ink"
        >
          <Download size={16} aria-hidden />
          {main.label}
        </a>
      )}
      <p className="text-xs text-ink-2">
        {main ? `${t(locale, "Finns även för")} ` : `${t(locale, "Hilltop-appen finns för")} `}
        {others.map((o, i) => (
          <span key={o.href}>
            {i > 0 && ` ${t(locale, "och")} `}
            <a href={o.href} download className={link} aria-label={o.label}>
              {o.short}
            </a>
          </span>
        ))}
      </p>
    </div>
  );
}
