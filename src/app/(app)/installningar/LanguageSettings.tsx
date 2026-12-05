"use client";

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
      <p className="mt-2 text-sm text-muted">{t(value, "Välj vilket språk som visas i Hilltop.")}</p>
      <div role="radiogroup" aria-label={t(value, "Språk")} className="mt-4 inline-flex rounded-lg border border-line bg-surface p-0.5">
        {LOCALES.map((l) => (
          <button
            key={l.key}
            type="button"
            role="radio"
            aria-checked={value === l.key}
            disabled={pending}
            onClick={() => {
              setValue(l.key);
              start(async () => {
                await setLocale(l.key);
              });
            }}
            className={`rounded-md px-4 py-1.5 text-sm transition-colors ${
              value === l.key ? "bg-primary font-medium text-white" : "text-ink-2 hover:text-ink"
            }`}
          >
            {l.label}
          </button>
        ))}
      </div>
    </section>
  );
}
