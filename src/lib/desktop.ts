/**
 * Hilltop som Mac-app (Tauri, mappen desktop/). Appen visar samma sida som webbläsaren,
 * men ger sidan en liten brygga (window.__TAURI__) med det appen tillåter – i dag bara
 * siffran på Dock-ikonen. Utanför appen gör funktionerna ingenting.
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

/**
 * Mac-appens nedladdning (public/download). null = ingen app publicerad än, och då visas ingen länk.
 * Bygg en ny version i desktop/ (npm run build) och kopiera .dmg-filen hit när appen ändras.
 */
export const MAC_DOWNLOAD: { version: string; href: string } | null = { version: "0.1.0", href: "/download/Hilltop.dmg" };
