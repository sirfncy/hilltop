"use client";

import "./globals.css";
import { ErrorState } from "@/components/ErrorState";
import { themeBootScript } from "@/lib/theme";

/** Sista skyddsnätet: om själva grundlayouten fallerar. Egen <html> enligt Next. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="sv" data-accent="blue" suppressHydrationWarning>
      <head>
        <title>Hilltop</title>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body className="h-full bg-canvas text-[14px] xl:text-[15px]">
        <ErrorState error={error} retry={retry} />
      </body>
    </html>
  );
}
