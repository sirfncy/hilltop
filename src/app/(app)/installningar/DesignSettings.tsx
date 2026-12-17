"use client";

import { onRadioGroupKeyDown, useRadioGroup } from "@/lib/hooks/useRadioGroup";
import { useSyncExternalStore, useRef } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useT } from "@/components/LocaleProvider";
import { setAppearance } from "@/lib/actions/locale";
import { ACCENTS, MODES, applyThemePrefs, subscribeTheme, themeSnapshot, serverThemeSnapshot, type ThemePrefs } from "@/lib/theme";

const MODE_ICONS = { light: Sun, dark: Moon, auto: Monitor } as const;

/** Läge och färgtema. Sparas på kontot – samma på alla enheter. */
export function DesignSettings() {
  const radios = useRef<HTMLDivElement>(null);
  useRadioGroup(radios);
  const radios2 = useRef<HTMLDivElement>(null);
  useRadioGroup(radios2);
  // Läser valet från <html> (satt av startskriptet), så att rätt val syns direkt
  const prefs = JSON.parse(useSyncExternalStore(subscribeTheme, themeSnapshot, serverThemeSnapshot)) as ThemePrefs;
  const save = (next: ThemePrefs) => {
    applyThemePrefs(next);
    void setAppearance(next);
  };
  const tr = useT();

  const option = (on: boolean) =>
    `flex items-center gap-3 rounded-xl border bg-surface px-4 py-3 text-left transition-colors ${
      on ? "border-primary" : "border-line hover:border-line-strong"
    }`;

  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{tr("Läge")}</h2>
      <div ref={radios} onKeyDown={onRadioGroupKeyDown} role="radiogroup" aria-label={tr("Läge")} className="mb-10 mt-3 grid gap-2 sm:grid-cols-3 sm:gap-3">
        {MODES.map((m) => {
          const on = prefs.mode === m.key;
          const Icon = MODE_ICONS[m.key];
          return (
            <button key={m.key} type="button" role="radio" aria-checked={on} onClick={() => save({ ...prefs, mode: m.key })} className={option(on)}>
              <Icon size={18} strokeWidth={1.8} className={`shrink-0 ${on ? "text-primary" : "text-muted"}`} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{tr(m.label)}</span>
                <span className="block text-xs text-muted">{tr(m.hint)}</span>
              </span>
            </button>
          );
        })}
      </div>

      {prefs.mode !== "dark" && (
        <>
          <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{tr("Färg")}</h2>
          <div ref={radios2} onKeyDown={onRadioGroupKeyDown} role="radiogroup" aria-label={tr("Färg")} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
            {ACCENTS.map((a) => {
              const on = prefs.accent === a.key;
              return (
                <button key={a.key} type="button" role="radio" aria-checked={on} onClick={() => save({ ...prefs, accent: a.key })} className={option(on)}>
                  <span className={`grid size-6 shrink-0 place-items-center rounded-full ${a.swatch}`}>
                    {on && <Check size={14} strokeWidth={2.5} className="text-on-primary" />}
                  </span>
                  <span className="text-sm font-medium">{tr(a.label)}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
