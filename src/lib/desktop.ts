/**
 * Hilltop som Mac-app (Tauri, mappen desktop/). Appen visar samma sida som webbläsaren,
 * men ger sidan en liten brygga (window.__TAURI__) med det appen tillåter – i dag bara
 * siffran på Dock-ikonen, notiser, dagens timmar i menyraden och "Starta om" när en ny
 * app-version är installerad (se desktop/src-tauri/src/lib.rs). Utanför appen gör funktionerna ingenting.
 */
type TauriBridge = {
  window?: { getCurrentWindow?: () => { setBadgeCount: (count?: number) => Promise<void> } };
  core?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
};

const bridge = (): TauriBridge | null =>
  typeof window !== "undefined" ? ((window as unknown as { __TAURI__?: TauriBridge }).__TAURI__ ?? null) : null;

/** Körs sidan inne i Mac-appen? */
export const isDesktopApp = () => bridge() !== null;

/** Antal olästa på Dock-ikonen (0 tar bort siffran). */
export function setDesktopBadge(count: number) {
  const win = bridge()?.window?.getCurrentWindow?.();
  win?.setBadgeCount(count > 0 ? count : undefined).catch(() => {});
}

const invoke = (cmd: string, args: Record<string, unknown>) => {
  bridge()?.core?.invoke(cmd, args).catch(() => {});
};

/** Riktig notis i appen (Notiscenter). Klick öppnar `path` i Hilltop. */
export function desktopNotify(title: string, body: string, path = "/inbox") {
  invoke("notify", { title, body, path });
}

/** Dagens timmar i menyraden: `label` bredvid ikonen ("6,5 h"), `detail` i menyn ("Idag: 6,5 av 8 h"). */
export function setDesktopToday(label: string, detail: string) {
  invoke("set_today", { label, detail });
}

/** Kan en systemnotis visas? I appen alltid; i webbläsaren om man har tillåtit det. */
export const canNotify = () =>
  isDesktopApp() || (typeof Notification !== "undefined" && Notification.permission === "granted");

/**
 * Systemnotis: i appen en Mac-notis (klick öppnar `path`), i webbläsaren en webbnotis (klick kör `onClick`).
 */
export function systemNotify(title: string, body: string, { path, onClick }: { path: string; onClick?: () => void }) {
  if (isDesktopApp()) return desktopNotify(title, body, path);
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const n = new Notification(title, { body });
  n.onclick = () => {
    window.focus();
    onClick?.();
    n.close();
  };
}

/** Versionen som appen har installerat och som väntar på omstart (appen sätter den; null = ingen). */
export const pendingDesktopUpdate = (): string | null =>
  typeof window !== "undefined" ? ((window as unknown as { __HILLTOP_UPDATE__?: string }).__HILLTOP_UPDATE__ ?? null) : null;

/** Startar om appen med den nya versionen: appen fångar adressen och startar om. */
export function restartDesktopApp() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- appen fångar adressen, ingen sida
  window.location.assign("/__app/restart");
}

/**
 * Mac-appens nedladdning (public/download). null = ingen app publicerad än, och då visas ingen länk.
 * Bygg en ny version i desktop/ (npm run build) och kopiera .dmg-filen hit när appen ändras.
 */
/** Windows-appens nedladdning – sätts av desktop/release-windows.sh. null = ingen publicerad än. */
export const WINDOWS_DOWNLOAD: { version: string; href: string } | null = { version: "0.4.0", href: "/download/Hilltop-Setup.exe" };

export const MAC_DOWNLOAD: { version: string; href: string } | null = { version: "0.4.0", href: "/download/Hilltop.dmg" };

/**
 * Det lilla fönstret vid menyraden (app/snabbtid): "close" gömmer det, "saved" säger till huvudfönstret
 * att tid har sparats (så att menyradens timmar uppdateras), "resize" anpassar höjden efter innehållet.
 */
export function quickWindow(action: "close" | "saved"): void;
export function quickWindow(action: "resize", height: number): void;
export function quickWindow(action: "close" | "saved" | "resize", height?: number) {
  if (action === "resize") invoke("quick_resize", { height });
  else invoke(action === "close" ? "quick_close" : "quick_saved", {});
}
