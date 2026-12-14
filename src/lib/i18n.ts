export type Locale = "sv" | "en";
export const LOCALES: { key: Locale; label: string }[] = [
  { key: "sv", label: "Svenska" },
  { key: "en", label: "English" },
];

/**
 * Engelska texter (src/lib/translations/en.ts). På servern finns de alltid. I webbläsaren laddas de bara
 * när språket är engelska, så att den som kör på svenska slipper hämta hela ordlistan (ca 100 KB).
 * LocaleProvider väntar in listan innan sidan visas, så ingen ser svensk text blinka förbi.
 */
let en: Record<string, string> | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

if (typeof window === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  en = (require("./translations/en") as typeof import("./translations/en")).en;
}

/** Är den engelska ordlistan laddad? */
export function englishReady(): boolean {
  return en !== null;
}

/** Laddar den engelska ordlistan (en gång). */
export function loadEnglish(): Promise<void> {
  if (en) return Promise.resolve();
  loading ??= import("./translations/en").then((m) => {
    en = m.en;
    listeners.forEach((l) => l());
  });
  return loading;
}

/** Anropas när den engelska ordlistan har laddats. */
export function onEnglishLoaded(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

// Valt språk engelska: börja hämta ordlistan direkt, parallellt med resten av sidan
if (typeof window !== "undefined" && /(?:^|;\s*)locale=en(?:;|$)/.test(document.cookie)) void loadEnglish();

/**
 * Översätter en svensk text. Variabler skrivs som {namn} i texten:
 * t(locale, "Vecka {n}", { n: 50 }) → "Vecka 50" / "Week 50".
 */
export function t(locale: Locale, text: string, vars?: Record<string, string | number>): string {
  const out = locale === "en" ? (en?.[text] ?? text) : text;
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out;
}

/** Språkkod för datum och siffror (toLocaleDateString m.m.). */
export function dateLocale(locale: Locale): string {
  return locale === "en" ? "en-GB" : "sv-SE";
}
