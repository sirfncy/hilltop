import type * as SentryTypes from "@sentry/nextjs";

/**
 * Felrapporter från servern till Sentry (server actions, sidor, API). Bara när
 * NEXT_PUBLIC_SENTRY_DSN finns (Vercel) – och Sentry laddas bara då, så servern startar snabbare.
 * Tar också emot webbläsarens rapporter på /monitoring.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

export async function register() {
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    // Skicka bara själva felet: inga användaruppgifter, cookies, headers, innehåll i anrop eller sökparametrar
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, genAI: { inputs: false, outputs: false } },
    integrations: [Sentry.serveTunnelIntegration({ path: "/monitoring" })],
  });
}

export async function onRequestError(...args: Parameters<typeof SentryTypes.captureRequestError>) {
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  return Sentry.captureRequestError(...args);
}
