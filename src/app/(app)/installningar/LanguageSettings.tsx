"use client";

import { safeAction } from "@/lib/safeAction";
import { Segmented } from "@/components/Segmented";
import { useState, useTransition } from "react";
import { setLocale } from "@/lib/actions/locale";
import { LOCALES, loadEnglish, t, type Locale } from "@/lib/i18n";

/** Språkval: svenska eller engelska. */
export function LanguageSettings({ locale }: { locale: Locale }) {
  const [value, setValue] = useState(locale);
  const [, start] = useTransition();
  return (
    <section>
      <h2 className="text-sm font-medium text-ink">{t(value, "Språk")}</h2>
      <Segmented
        label={t(value, "Språk")}
        className="mt-4"
        value={value}
        options={LOCALES.map((l) => ({ value: l.key, label: l.label }))}
        onChange={(key) => {
          setValue(key);
          document.documentElement.lang = key; // skärmläsare läser rätt språk direkt
          start(async () => {
            // Engelska: hämta ordlistan först, så att sidan byter språk direkt när den laddas om
            if (key === "en") await loadEnglish();
            await safeAction(setLocale(key));
          });
        }}
      />
    </section>
  );
}
