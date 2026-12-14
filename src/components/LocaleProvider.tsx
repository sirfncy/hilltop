"use client";

import { createContext, use, useCallback, useContext } from "react";
import { englishReady, loadEnglish, t, type Locale } from "@/lib/i18n";

const LocaleContext = createContext<Locale>("sv");

/** Valt språk i klientkomponenter (sätts av LocaleProvider i layouten). */
export const useLocale = () => useContext(LocaleContext);

/** Översättare för klientkomponenter: const tr = useT(); tr("Spara"). */
export function useT() {
  const locale = useContext(LocaleContext);
  return useCallback((text: string, vars?: Record<string, string | number>) => t(locale, text, vars), [locale]);
}

export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  // Engelska: vänta in ordlistan innan något visas (den laddas bara för dem som valt engelska)
  if (locale === "en" && !englishReady()) use(loadEnglish());
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}
