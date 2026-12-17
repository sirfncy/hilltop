import * as Sentry from "@sentry/nextjs";

/**
 * Felrapporter från servern till Sentry (server actions, sidor, API). Bara när
 * NEXT_PUBLIC_SENTRY_DSN finns (Vercel). Tar också emot webbläsarens rapporter på /monitoring.
 */
export function register() {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    // Skicka bara själva felet: inga användaruppgifter, cookies, headers, innehåll i anrop eller sökparametrar
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, genAI: { inputs: false, outputs: false } },
    tracesSampleRate: 0.1,
    integrations: [Sentry.serveTunnelIntegration({ path: "/monitoring" })],
  });
}

export const onRequestError = Sentry.captureRequestError;
