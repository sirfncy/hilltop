"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { setAppearance, setLocale } from "@/lib/actions/locale";
import { applyThemePrefs, DEFAULT_THEME, themeSnapshot, type ThemePrefs } from "@/lib/theme";
import { useLocale } from "./LocaleProvider";
import type { Profile } from "@/lib/types";

/**
 * Utseende och språk följer kontot, inte enheten. Vid varje sidladdning jämförs kontots val
 * med det som gäller i den här webbläsaren:
 * - kontot har ett val → det används här också (byter färger direkt, språket med en uppdatering)
 * - kontot har inget val än → den här webbläsarens val sparas på kontot (så flyttas gamla val med)
 */
export function AccountPrefsSync({ profile }: { profile: Pick<Profile, "theme_mode" | "theme_accent" | "locale"> }) {
  const router = useRouter();
  const locale = useLocale();
  const { theme_mode, theme_accent, locale: accountLocale } = profile;

  useEffect(() => {
    const here = JSON.parse(themeSnapshot()) as ThemePrefs;
    if (theme_mode && theme_accent) {
      if (here.mode !== theme_mode || here.accent !== theme_accent) applyThemePrefs({ mode: theme_mode, accent: theme_accent });
    } else if (here.mode !== DEFAULT_THEME.mode || here.accent !== DEFAULT_THEME.accent) {
      void setAppearance(here);
    }
  }, [theme_mode, theme_accent]);

  useEffect(() => {
    if (accountLocale && accountLocale !== locale) {
      void setLocale(accountLocale).then(() => router.refresh());
    } else if (!accountLocale && locale === "en") {
      void setLocale(locale);
    }
  }, [accountLocale, locale, router]);

  return null;
}
