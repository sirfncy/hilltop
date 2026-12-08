"use client";

import { Segmented } from "@/components/Segmented";
import { useState, useTransition } from "react";
import { setLocale } from "@/lib/actions/locale";
import { LOCALES, t, type Locale } from "@/lib/i18n";

/** Språkval: svenska eller engelska. */
export function LanguageSettings({ locale }: { locale: Locale }) {
  const [value, setValue] = useState(locale);
  const [pending, start] = useTransition();
  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{t(value, "Språk")}</h2>
      <Segmented
        label={t(value, "Språk")}
        className="mt-4"
        value={value}
        options={LOCALES.map((l) => ({ value: l.key, label: l.label }))}
        onChange={(key) => {
          setValue(key);
          start(async () => {
            await setLocale(key);
          });
        }}
      />
    </section>
  );
}
