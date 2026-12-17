"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { isDesktopApp, MAC_DOWNLOAD } from "@/lib/desktop";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";

/** Länk till Mac-appen under inloggningen – bara på en Mac, och inte inne i appen själv. */
export function DesktopDownload() {
  const locale = useClientLocale();
  const [show, setShow] = useState(false);
  useEffect(() => {
    // iPad säger sig också vara en Mac, men har pekskärm
    const mac = /Macintosh|Mac OS X/.test(navigator.userAgent) && navigator.maxTouchPoints <= 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- webbläsaren är bara känd i klienten
    setShow(mac && !isDesktopApp());
  }, []);
  if (!MAC_DOWNLOAD || !show) return null;
  return (
    <a
      href={MAC_DOWNLOAD.href}
      download
      className="mx-auto mt-6 flex h-[38px] w-fit items-center gap-2 rounded-full bg-surface/70 px-4 text-sm font-medium text-ink-2 shadow-sm transition-colors hover:bg-surface hover:text-ink"
    >
      <Download size={16} aria-hidden />
      {t(locale, "Ladda ner Hilltop för Mac")}
    </a>
  );
}
