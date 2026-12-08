"use client";

import Link from "next/link";
import { t } from "@/lib/i18n";
import { useClientLocale } from "@/lib/clientLocale";

/** Sidan finns inte (fel adress, borttaget projekt …). */
export default function NotFound() {
  const locale = useClientLocale();
  return (
    <main className="grid h-full place-items-center bg-canvas p-6">
      <title>{`${t(locale, "Sidan finns inte")} · Hilltop`}</title>
      <div className="max-w-md text-center">
        <p className="text-sm font-medium text-muted">404</p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">{t(locale, "Sidan finns inte")}</h1>
        <p className="mt-3 text-ink-2">
          {t(locale, "Länken kan vara fel, eller så har sidan tagits bort eller flyttats.")}
        </p>
        <Link
          href="/veckoplan"
          className="mt-6 inline-flex rounded-md bg-primary px-3 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover"
        >
          {t(locale, "Till startsidan")}
        </Link>
      </div>
    </main>
  );
}
