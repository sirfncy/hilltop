import { Suspense } from "react";
import { AuthShell } from "../AuthShell";
import { OpenBrowser } from "./OpenBrowser";

export const metadata = { title: "Logga in · Hilltop" };

/** Steg 2 (i Mac-appen): öppnar inloggningen i webbläsaren och väntar. */
export default function DesktopWaitPage() {
  return (
    <AuthShell>
      <Suspense>
        <OpenBrowser />
      </Suspense>
    </AuthShell>
  );
}
