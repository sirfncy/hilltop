"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";
import { validDesktopState } from "@/lib/desktopLogin";

/** Appen fångar adressen /auth/desktop/browser och öppnar den i webbläsaren i stället. */
export function OpenBrowser() {
  const locale = useClientLocale();
  const state = useSearchParams().get("state");
  const href = validDesktopState(state) ? `/auth/desktop/browser?state=${state}` : null;
  const open = () => {
    if (href) window.location.href = href;
  };
  useEffect(() => {
    if (href) window.location.href = href;
  }, [href]);

  if (!href) {
    return (
      <p className="text-ink-2">
        {t(locale, "Inloggningen kunde inte startas.")}{" "}
        <Link href="/login" className="text-primary hover:underline">
          {t(locale, "Försök igen")}
        </Link>
      </p>
    );
  }
  return (
    <>
      <p className="font-medium text-ink">{t(locale, "Fortsätt i webbläsaren")}</p>
      <p className="mt-2 text-sm text-ink-2">{t(locale, "Logga in i fönstret som öppnades. Sedan kommer du tillbaka hit, inloggad.")}</p>
      <div className="mt-6 flex justify-center gap-2">
        <button type="button" onClick={open} className="h-[38px] rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-subtle">
          {t(locale, "Öppna igen")}
        </button>
        <Link href="/login" className="inline-flex h-[38px] items-center rounded-lg px-4 text-sm text-muted hover:bg-subtle hover:text-ink">
          {t(locale, "Avbryt")}
        </Link>
      </div>
    </>
  );
}
