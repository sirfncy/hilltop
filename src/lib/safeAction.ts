import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import { t } from "@/lib/i18n";
import { trackSave } from "@/lib/saves";
import { reportToSentry } from "@/lib/sentry";
import { reloadIfStaleVersion } from "@/lib/staleVersion";

/** Gör ett kastat fel till en text att visa. Nexts egna redirect/notFound kastas vidare. */
export function actionErrorText(error: unknown): string {
  unstable_rethrow(error);
  const locale = /(?:^|;\s*)locale=en(?:;|$)/.test(document.cookie) ? "en" : "sv";
  if (unstable_isUnrecognizedActionError(error)) {
    reloadIfStaleVersion(error);
    return t(locale, "Hilltop har uppdaterats. Kopiera det du skrivit, ladda om sidan och försök igen.");
  }
  console.error(error);
  void reportToSentry(error);
  return t(locale, "Det gick inte att nå Hilltop. Kontrollera uppkopplingen och försök igen.");
}

type Safe<T> = T extends void ? { error?: string } : T;

/**
 * Ett avbrott (nätverksfel, ny publicering) blir ett vanligt { error } i stället för att kasta
 * – annars byts sidan ut mot felsidan och osparad text försvinner.
 */
export async function safely<T extends { error?: string } | void>(answer: Promise<T>): Promise<Safe<T>> {
  try {
    return ((await answer) ?? {}) as Safe<T>;
  } catch (error) {
    return { error: actionErrorText(error) } as Safe<T>;
  }
}

/** Sparar med en serveråtgärd. Läsningar som kan visa det du sparar väntar in den (se read.ts). */
export function safeAction<T extends { error?: string } | void>(action: Promise<T>): Promise<Safe<T>> {
  trackSave(action);
  return safely(action);
}
