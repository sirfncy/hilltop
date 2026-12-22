import { captureException, init } from "@sentry/nextjs";

/* Den stora delen av felrapporteringen. Laddas i efterhand av sentry.ts – importera aldrig härifrån. */
init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  // Via vår egen server, så att annonsblockerare inte stoppar rapporterna
  tunnel: "/monitoring",
  // Skicka bara själva felet: inga användaruppgifter, cookies, headers, innehåll i anrop eller sökparametrar
  dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, genAI: { inputs: false, outputs: false } },
});

export { captureException };
