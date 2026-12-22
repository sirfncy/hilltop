/*
 * Felrapporter från webbläsaren till Sentry. Bara när NEXT_PUBLIC_SENTRY_DSN finns (Vercel) –
 * aldrig lokalt eller i demoläget. Inga personuppgifter, ingen skärminspelning.
 *
 * Sentry är stort (omkring 55 kB på varje sida), så det hämtas först när sidan är klar.
 * Går något fel innan dess hämtas det direkt, och felet skickas när det är på plats.
 */
const enabled = Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN);

let loading: Promise<typeof import("@/lib/sentryClient") | undefined> | undefined;

function load() {
  loading ??= import("@/lib/sentryClient").then(
    (sentry) => {
      // Härifrån fångar Sentry felen själv
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      return sentry;
    },
    () => {
      loading = undefined; // utan uppkoppling: nytt försök vid nästa fel
      return undefined;
    },
  );
  return loading;
}

/** Skickar ett fel som vi själva har fångat (felsidan, en sparning som inte gick fram). */
export async function reportToSentry(error: unknown) {
  if (enabled) (await load())?.captureException(error);
}

const onError = (e: ErrorEvent) => void reportToSentry(e.error ?? e.message);
const onRejection = (e: PromiseRejectionEvent) => void reportToSentry(e.reason);

/** Körs innan sidan blir klickbar (instrumentation-client.ts). */
export function startSentry() {
  if (!enabled) return;
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  const whenIdle = () => ("requestIdleCallback" in window ? requestIdleCallback(load, { timeout: 5000 }) : setTimeout(load, 2000));
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}
