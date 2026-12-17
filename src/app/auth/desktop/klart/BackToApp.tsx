"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";
import { DESKTOP_DEEP_LINK } from "@/lib/desktopLogin";

/** Öppnar Mac-appen (hilltop://auth?…) – bara den adressen, aldrig någon annan. */
export function BackToApp() {
  const locale = useClientLocale();
  const raw = useSearchParams().get("to");
  const to = raw?.startsWith(`${DESKTOP_DEEP_LINK}?`) ? raw : null;
  useEffect(() => {
    if (to) window.location.href = to;
  }, [to]);
  return (
    <>
      <p className="font-medium text-ink">{t(locale, "Du är inloggad i Hilltop-appen")}</p>
      <p className="mt-2 text-sm text-ink-2">{t(locale, "Du kan stänga den här fliken.")}</p>
      {to && (
        <a href={to} className="mt-6 inline-flex h-[38px] items-center rounded-lg bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary-hover">
          {t(locale, "Öppna Hilltop")}
        </a>
      )}
    </>
  );
}
