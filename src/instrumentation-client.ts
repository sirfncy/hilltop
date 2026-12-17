import * as Sentry from "@sentry/nextjs";

// Felrapporter från webbläsaren till Sentry. Bara när NEXT_PUBLIC_SENTRY_DSN finns (Vercel) –
// aldrig lokalt eller i demoläget. Inga personuppgifter, ingen skärminspelning.
// Rapporterna går via vår egen server (/monitoring) så att annonsblockerare inte stoppar dem.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN),
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  tunnel: "/monitoring",
  // Skicka bara själva felet: inga användaruppgifter, cookies, headers, innehåll i anrop eller sökparametrar
  dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, genAI: { inputs: false, outputs: false } },
  tracesSampleRate: 0.1,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
