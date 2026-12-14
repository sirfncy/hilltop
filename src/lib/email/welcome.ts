import { sendMail } from "./postmark";
import { emailBadge, type EmailIcon } from "./badge";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Färger från designtokens i globals.css. Mejl kan inte använda CSS-variabler.
const C = { primary: "#385b76", line: "#dfe9ec", ink: "#0a0a0a", ink2: "#4f4f4f", muted: "#7a7a7a" };

function layout(input: { icon: EmailIcon; heading?: string; first: string; intro: string; url: string; button: string; after?: string }): { html: string; text: string } {
  const { icon, first, intro, url, button, after } = input;
  const heading = input.heading ?? `Välkommen, ${first}!`;
  const html = `<!doctype html><html lang="sv"><body style="margin:0;padding:0;background:#ffffff">
<div style="background:#ffffff;padding:32px 16px;font-family:'Bricolage Grotesque',system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto">
<p style="margin:0 0 16px;font-size:20px;font-weight:700;letter-spacing:-0.01em;color:${C.primary}">Hilltop</p>
<div style="background:#ffffff;border:1px solid ${C.line};border-radius:12px;padding:28px">
${emailBadge(icon)}
<p style="margin:0 0 12px;font-size:20px;line-height:1.3;font-weight:600;color:${C.ink}">${esc(heading)}</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:${C.ink2}">${esc(intro)}</p>
<a href="${esc(url)}" style="display:inline-block;background:${C.primary};color:#ffffff;padding:11px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600">${button}</a>
${after ? `<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:${C.muted}">${esc(after)}</p>` : ""}
</div>
</div></div></body></html>`;
  const text = `${heading}\n\n${intro}\n\n${url}${after ? `\n\n${after}` : ""}`;
  return { html, text };
}

/**
 * Välkomstmejl till en anställd: inget lösenord att välja, man loggar alltid in med Google
 * (samma adress som inbjudan). Samma Google-inloggning ger automatiskt åtkomst till kalender
 * och mejl i Hilltop – ingen separat koppling behövs.
 */
export async function sendEmployeeWelcomeEmail(input: { to: string; fullName: string; origin: string }): Promise<boolean> {
  const first = input.fullName.split(" ")[0] || input.fullName;
  const { html, text } = layout({
    icon: "welcome",
    first,
    intro: "Du har blivit inbjuden till Hilltop. Logga in med Google – använd samma e-postadress som den här inbjudan skickades till. Du behöver inget lösenord.",
    url: `${input.origin}/login`,
    button: "Logga in med Google",
    after: "Kalender och mejl kopplas automatiskt när du loggar in, så du slipper koppla något separat.",
  });
  return sendMail({ to: input.to, subject: "Välkommen till Hilltop", html, text });
}

/** Mejl med en länk för att välja ett nytt lösenord, efter "glömt lösenord". Länken gäller en gång och går ut efter en timme. */
export async function sendPasswordResetEmail(input: { to: string; fullName: string; passwordUrl: string }): Promise<boolean> {
  const first = input.fullName.split(" ")[0] || input.fullName;
  const { html, text } = layout({
    icon: "welcome",
    heading: `Återställ ditt lösenord, ${first}`,
    first,
    intro: "Vi fick en förfrågan om att återställa lösenordet för ditt konto i Hilltop. Klicka nedan för att välja ett nytt.",
    url: input.passwordUrl,
    button: "Välj nytt lösenord",
    after: "Bad du inte om det här kan du ignorera mejlet – ditt lösenord ändras inte förrän du klickat och valt ett nytt. Länken fungerar en gång och går ut efter en timme.",
  });
  return sendMail({ to: input.to, subject: "Återställ ditt lösenord – Hilltop", html, text });
}

/**
 * Välkomstmejl till en kund: en engångslänk för att välja lösenord. Därefter loggar
 * man in med e-post och lösenord (aldrig Google).
 */
export async function sendCustomerWelcomeEmail(input: { to: string; fullName: string; origin: string; passwordUrl: string }): Promise<boolean> {
  const first = input.fullName.split(" ")[0] || input.fullName;
  const { html, text } = layout({
    icon: "welcome",
    first,
    intro: "Du har blivit inbjuden till Hilltop, där du kan följa projektet. Börja med att välja ett lösenord.",
    url: input.passwordUrl,
    button: "Välj lösenord",
    after: "När lösenordet är sparat loggar du in med din e-postadress och ditt lösenord. Länken fungerar en gång och går ut efter en dag – be oss om en ny om den har slutat fungera.",
  });
  return sendMail({ to: input.to, subject: "Välkommen till Hilltop", html, text });
}
