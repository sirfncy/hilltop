/**
 * Inloggning i Mac-appen via den vanliga webbläsaren. Google tillåter inte inloggning inne i
 * appens fönster, så:
 * 1. Appen går till /auth/desktop/start: en slumpad kod sparas som cookie i appen.
 * 2. /auth/desktop/vantar ber appen öppna /auth/desktop/browser i webbläsaren (appen fångar adressen).
 * 3. I webbläsaren loggar man in som vanligt (Google eller e-post) och bekräftar sedan på
 *    /auth/desktop/bekrafta att det är man själv som loggar in i appen (samma kontrollkod visas i appen).
 *    Utan det steget kunde vem som helst skicka en länk och bli inloggad som den som klickade.
 *    Först då gör servern en engångsnyckel och sparar den i några minuter (tabellen desktop_logins). Tillbaka till appen
 *    går koden och ett engångsbevis: hilltop://auth?state=…&proof=…. Beviset finns bara på datorn där man godkände.
 *    Nyckeln finns alltså aldrig i någon adress (webbläsarens historik, loggar).
 * 4. Appen öppnar /auth/desktop/finish: koden måste stämma med cookien och beviset med det sparade, nyckeln hämtas och ger inloggningen.
 */
/** Så länge gäller en sparad nyckel. */
export const DESKTOP_LOGIN_MINUTES = 10;
export const DESKTOP_STATE_COOKIE = "desktop_login";
export const DESKTOP_DEEP_LINK = "hilltop://auth";

/** Koden appen skickar med: bara bokstäver, siffror, - och _ */
/**
 * Fyra siffror som visas både i appen och på bekräftelsesidan i webbläsaren, så att man ser att det
 * är sin egen inloggning man godkänner. Ingen hemlighet – bara en jämförelse för ögat.
 */
export function desktopLoginCode(state: string) {
  let h = 2166136261;
  for (let i = 0; i < state.length; i++) h = Math.imul(h ^ state.charCodeAt(i), 16777619);
  return String((h >>> 0) % 10000).padStart(4, "0");
}

export const validDesktopState = (state: string | null): state is string => !!state && /^[A-Za-z0-9_-]{32,64}$/.test(state);
