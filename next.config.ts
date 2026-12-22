import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const isProd = process.env.NODE_ENV === "production";
const supabaseOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : "";
// Direktuppdateringen av bräden går över en websocket till Supabase
const supabaseSocket = supabaseOrigin.replace(/^http/, "ws");

// Innehållspolicy: appen får bara ladda kod, bilder och data från sig själv och Supabase.
// 'unsafe-inline' behövs för Next.js egna inbyggda skript och för tema-skriptet i layout.tsx.
// (form-action är medvetet utelämnad: godkänn-sidan för Claude skickar vidare till Claudes egen adress.)
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${supabaseOrigin}`.trim(),
  // ipc: = Mac-appens (Tauri) brygga till sidan, för siffran på Dock-ikonen. Används bara inne i appen.
  `connect-src 'self' ${supabaseOrigin} ${supabaseSocket} ipc: http://ipc.localhost`.replace(/\s+/g, " ").trim(),
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  ...(isProd
    ? [
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        { key: "Content-Security-Policy", value: csp },
      ]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // En sida man nyss besökt visas direkt från webbläsarens minne i 30 sekunder i stället för att
    // hämtas om. Egna ändringar (server actions) tömmer minnet, så det man själv sparat syns ändå direkt.
    staleTimes: { dynamic: 30 },
  },
  // Kunderna låg tidigare under /projekt. Gamla länkar (mejl, bokmärken, delade ärendelänkar) skickas vidare,
  // med ?arende=, ?flik= osv. kvar.
  async redirects() {
    return [
      { source: "/projekt", destination: "/kunder", permanent: true },
      { source: "/projekt/:path*", destination: "/kunder/:path*", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // favicon.ico saknar cache-busting (till skillnad från icon.svg/apple-icon.png,
      // som får en hash i URL:en) och skulle annars cachas i ett år (immutable) av
      // Next.js egen statiska hantering – det gjorde att en ny favicon aldrig slog
      // igenom på live, bara i localhost där den cachen inte används.
      { source: "/favicon.ico", headers: [{ key: "Cache-Control", value: "public, max-age=3600, must-revalidate" }] },
      // Bakgrundstexturen ändras aldrig – webbläsaren sparar den i ett år. Byt filnamn (grain-v3 …) om den görs om.
      // Mac-appen: hämtas alltid färsk, så en ny version slår igenom direkt
      { source: "/download/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
      { source: "/grain-v2.jpg", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Sentry: läsbara felrapporter (källkartor laddas upp vid bygget när SENTRY_AUTH_TOKEN finns i Vercel)
export default withSentryConfig(nextConfig, {
  org: "emil-seres",
  project: "hilltop",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  // Sidbyten rapporteras bara vid prestandamätning, som är avstängd (nedan)
  suppressOnRouterTransitionStartWarning: true,
  // Bara felrapporter: prestandamätning och felsökningstexter tas bort ur koden som laddas
  bundleSizeOptimizations: { excludeTracing: true, excludeDebugStatements: true },
});
