import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import * as Sentry from "@sentry/nextjs";
import { t } from "@/lib/i18n";
import { reloadIfStaleVersion } from "@/lib/staleVersion";

/** Står det text i något fält som skulle försvinna om sidan laddades om? Hellre ett ja för mycket. */
function hasTypedText(): boolean {
  const fields = document.querySelectorAll<HTMLElement>(
    'textarea, [contenteditable="true"], [role="dialog"] input, input:focus',
  );
  return [...fields].some((el) => {
    if (el instanceof HTMLInputElement) return /^(text|url|email|search|tel|number)$/.test(el.type) && el.value.trim() !== "";
    if (el instanceof HTMLTextAreaElement) return el.value.trim() !== "";
    return (el.textContent ?? "").trim() !== "";
  });
}

/** Gör ett kastat fel till en text att visa. Nexts egna redirect/notFound kastas vidare. */
export function actionErrorText(error: unknown): string {
  unstable_rethrow(error);
  const locale = /(?:^|;\s*)locale=en(?:;|$)/.test(document.cookie) ? "en" : "sv";
  if (unstable_isUnrecognizedActionError(error)) {
    // Appen har publicerats om: ladda bara om själv när ingen skriven text kan gå förlorad
    if (!hasTypedText()) reloadIfStaleVersion(error);
    return t(locale, "Hilltop har uppdaterats. Kopiera det du skrivit, ladda om sidan och försök igen.");
  }
  console.error(error);
  Sentry.captureException(error);
  return t(locale, "Det gick inte att nå Hilltop. Kontrollera uppkopplingen och försök igen.");
}

/**
 * Kör en serveråtgärd så att ett avbrott (nätverksfel, ny publicering) blir ett vanligt { error }
 * i stället för att kasta – annars byts sidan ut mot felsidan och osparad text försvinner.
 */
export async function safeAction<T extends { error?: string } | void>(action: Promise<T>): Promise<T extends void ? { error?: string } : T> {
  type Out = T extends void ? { error?: string } : T;
  try {
    return ((await action) ?? {}) as Out;
  } catch (error) {
    return { error: actionErrorText(error) } as Out;
  }
}
