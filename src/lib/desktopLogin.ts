/**
 * Inloggning i Mac-appen via den vanliga webbläsaren. Google tillåter inte inloggning inne i
 * appens fönster, så:
 * 1. Appen går till /auth/desktop/start: en slumpad kod sparas som cookie i appen.
 * 2. /auth/desktop/vantar ber appen öppna /auth/desktop/browser i webbläsaren (appen fångar adressen).
 * 3. I webbläsaren loggar man in som vanligt (Google eller e-post). Servern gör en engångsnyckel
 *    och skickar den tillbaka till appen via hilltop://auth?….
 * 4. Appen öppnar /auth/desktop/finish: koden måste stämma med cookien, och nyckeln ger inloggningen.
 */
export const DESKTOP_STATE_COOKIE = "desktop_login";
export const DESKTOP_DEEP_LINK = "hilltop://auth";

/** Koden appen skickar med: bara bokstäver, siffror, - och _ */
export const validDesktopState = (state: string | null): state is string => !!state && /^[A-Za-z0-9_-]{32,64}$/.test(state);
