/**
 * Hilltop som Mac-app (Tauri, mappen desktop/). Appen visar samma sida som webbläsaren,
 * men ger sidan en liten brygga (window.__TAURI__) med det appen tillåter – i dag bara
 * siffran på Dock-ikonen och "Starta om" när en ny app-version är installerad. Utanför appen gör funktionerna ingenting.
 */
type TauriBridge = {
  window?: { getCurrentWindow?: () => { setBadgeCount: (count?: number) => Promise<void> } };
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
export const MAC_DOWNLOAD: { version: string; href: string } | null = { version: "0.3.0", href: "/download/Hilltop.dmg" };
