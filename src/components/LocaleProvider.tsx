"use client";

import { createContext, useCallback, useContext } from "react";
import { t, type Locale } from "@/lib/i18n";

const LocaleContext = createContext<Locale>("sv");

/** Valt språk i klientkomponenter (sätts av LocaleProvider i layouten). */
export const useLocale = () => useContext(LocaleContext);

/** Översättare för klientkomponenter: const tr = useT(); tr("Spara"). */
export function useT() {
  const locale = useContext(LocaleContext);
  return useCallback((text: string, vars?: Record<string, string | number>) => t(locale, text, vars), [locale]);
}

export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}
