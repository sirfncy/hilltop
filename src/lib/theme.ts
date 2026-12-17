/**
 * Utseende (Inställningar → Design). Sparas på kontot (följer med till alla enheter, se
 * AccountPrefsSync) och i webbläsaren, så att rätt färger syns direkt innan sidan ritas.
 * Sätts som attribut på <html> – färgerna ligger i globals.css.
 *   data-mode   = light | dark | auto   (det man valt)
 *   data-accent = blue | green | yellow
 *   data-theme  = light | dark          (det som faktiskt visas just nu)
 */
export const ACCENTS = [
  { key: "blue", label: "Blå", swatch: "bg-swatch-blue" },
  { key: "green", label: "Grön", swatch: "bg-swatch-green" },
  { key: "yellow", label: "Gul", swatch: "bg-swatch-yellow" },
] as const;
export type Accent = (typeof ACCENTS)[number]["key"];

export const MODES = [
  { key: "light", label: "Ljust", hint: "Välj färg nedan" },
  { key: "dark", label: "Mörkt", hint: "Alltid mörkt" },
  { key: "auto", label: "Automatiskt", hint: "Följer din dator eller telefon" },
] as const;
export type Mode = (typeof MODES)[number]["key"];

export const THEME_STORAGE_KEY = "hilltop-theme";
export type ThemePrefs = { mode: Mode; accent: Accent };
export const DEFAULT_THEME: ThemePrefs = { mode: "light", accent: "blue" };

/**
 * Körs innan sidan ritas, så att rätt färger syns direkt (ingen blinkning).
 * Lyssnar också på systemets mörka läge och exponerar window.__hilltopTheme()
 * så att inställningssidan kan räkna om efter ett nytt val.
 */
export const themeBootScript = `try{var d=document.documentElement;d.lang=/(?:^|;\\s*)locale=en(?:;|$)/.test(document.cookie)?"en":"sv";var t=JSON.parse(localStorage.getItem("${THEME_STORAGE_KEY}")||"{}");d.dataset.accent=t.accent||"blue";d.dataset.mode=t.mode||(t.autoDark?"auto":"light");var m=matchMedia("(prefers-color-scheme: dark)"),u=function(){var x=d.dataset.mode;d.dataset.theme=x==="dark"||(x==="auto"&&m.matches)?"dark":"light"};u();m.addEventListener("change",u);window.__hilltopTheme=u}catch(e){}`;

/** Nuvarande val, läst från <html>. Som text så att React kan jämföra snabbt. */
export function themeSnapshot(): string {
  const d = document.documentElement.dataset;
  return JSON.stringify({ mode: d.mode ?? DEFAULT_THEME.mode, accent: d.accent ?? DEFAULT_THEME.accent });
}
export const serverThemeSnapshot = () => JSON.stringify(DEFAULT_THEME);

const listeners = new Set<() => void>();
export function subscribeTheme(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function applyThemePrefs(prefs: ThemePrefs) {
  const html = document.documentElement;
  html.setAttribute("data-mode", prefs.mode);
  html.setAttribute("data-accent", prefs.accent);
  (window as unknown as { __hilltopTheme?: () => void }).__hilltopTheme?.();
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
  listeners.forEach((cb) => cb());
}
