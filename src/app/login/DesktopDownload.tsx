"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { isDesktopApp, MAC_DOWNLOAD, WINDOWS_DOWNLOAD } from "@/lib/desktop";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";

/** Länk till appen under inloggningen – för Mac eller Windows, och inte inne i appen själv. */
export function DesktopDownload() {
  const locale = useClientLocale();
  const [system, setSystem] = useState<"mac" | "windows" | null>(null);
  useEffect(() => {
    if (isDesktopApp()) return;
    const ua = navigator.userAgent;
    // iPad säger sig också vara en Mac, men har pekskärm
    const mac = /Macintosh|Mac OS X/.test(ua) && navigator.maxTouchPoints <= 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- webbläsaren är bara känd i klienten
    setSystem(mac ? "mac" : /Windows NT/.test(ua) ? "windows" : null);
  }, []);
  const download = system === "mac" ? MAC_DOWNLOAD : system === "windows" ? WINDOWS_DOWNLOAD : null;
  if (!download) return null;
  return (
    <a
      href={download.href}
      download
      className="mx-auto mt-6 flex h-[38px] w-fit items-center gap-2 rounded-full bg-surface/70 px-4 text-sm font-medium text-ink-2 shadow-sm transition-colors hover:bg-surface hover:text-ink"
    >
      <Download size={16} aria-hidden />
      {t(locale, system === "mac" ? "Ladda ner Hilltop för Mac" : "Ladda ner Hilltop för Windows")}
    </a>
  );
}
