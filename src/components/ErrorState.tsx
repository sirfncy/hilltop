"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RotateCcw } from "lucide-react";
import { t } from "@/lib/i18n";
import { useClientLocale } from "@/lib/clientLocale";
import { reloadIfStaleVersion } from "@/lib/staleVersion";
import { reportToSentry } from "@/lib/sentry";

/** Vänligt felmeddelande med "Försök igen" – används av felsidorna. */
export function ErrorState({ error, retry }: { error: unknown; retry: () => void }) {
  const locale = useClientLocale();
  useEffect(() => {
    if (reloadIfStaleVersion(error)) return; // appen har publicerats om – hämta den nya versionen
    console.error(error);
    void reportToSentry(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";

  return (
    <div className="page grid min-h-[60vh] place-items-center">
      <div role="alert" className="max-w-md text-center">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{t(locale, "Något gick fel")}</h1>
        <p className="mt-3 text-ink-2">
          {t(locale, "Sidan kunde inte visas just nu. Det beror oftast på ett tillfälligt avbrott – försök igen om en stund.")}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover"
          >
            <RotateCcw size={14} aria-hidden />
            {t(locale, "Försök igen")}
          </button>
          <Link href="/veckoplan" className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
            {t(locale, "Till startsidan")}
          </Link>
        </div>
        {digest && <p className="mt-6 text-xs text-muted">{t(locale, "Felkod")}: {digest}</p>}
      </div>
    </div>
  );
}
