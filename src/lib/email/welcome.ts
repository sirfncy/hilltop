import { sendMail } from "./postmark";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Färger från designtokens i globals.css. Mejl kan inte använda CSS-variabler.
const C = { primary: "#385b76", line: "#dfe9ec", ink: "#0a0a0a", ink2: "#4f4f4f", muted: "#7a7a7a" };

/**
 * Välkomstmejl vid inbjudan.
 * Kund: länk för att välja lösenord (därefter loggar man in med e-post och lösenord).
 * Anställd: pekas till inloggningssidan och loggar in med Google.
 */
export async function sendWelcomeEmail(input: { to: string; fullName: string; origin: string; passwordUrl?: string }): Promise<boolean> {
  const { to, fullName, origin, passwordUrl } = input;
  const first = fullName.split(" ")[0] || fullName;
  const loginUrl = `${origin}/login`;
  const customer = Boolean(passwordUrl);
  const url = passwordUrl ?? loginUrl;
  const intro = customer
    ? "Du har blivit inbjuden till Hilltop, där du kan följa projektet. Börja med att välja ett lösenord."
    : "Du har blivit inbjuden till Hilltop. Gå till inloggningssidan och välj Fortsätt med Google – använd samma e-postadress som den här inbjudan skickades till.";
  const button = customer ? "Välj lösenord" : "Gå till inloggningen";
  const after = customer
    ? "När lösenordet är sparat loggar du in med din e-postadress och ditt lösenord. Länken fungerar en gång och går ut efter en dag – be oss om en ny om den har slutat fungera."
    : "";

  const html = `<!doctype html><html lang="sv"><body style="margin:0;padding:0;background:#ffffff">
<div style="background:#ffffff;padding:32px 16px;font-family:'Bricolage Grotesque',system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto">
<p style="margin:0 0 16px;font-size:20px;font-weight:700;letter-spacing:-0.01em;color:${C.primary}">Hilltop</p>
<div style="background:#ffffff;border:1px solid ${C.line};border-radius:12px;padding:28px">
<p style="margin:0 0 12px;font-size:20px;line-height:1.3;font-weight:600;color:${C.ink}">Välkommen, ${esc(first)}!</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:${C.ink2}">${esc(intro)}</p>
<a href="${esc(url)}" style="display:inline-block;background:${C.primary};color:#ffffff;padding:11px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600">${button}</a>
${after ? `<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:${C.muted}">${esc(after)}</p>` : ""}
</div>
</div></div></body></html>`;
  const text = `Välkommen, ${first}!\n\n${intro}\n\n${url}${after ? `\n\n${after}` : ""}`;
  return sendMail({ to, subject: "Välkommen till Hilltop", html, text });
}
