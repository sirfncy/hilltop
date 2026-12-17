import { Suspense } from "react";
import { AuthShell } from "../AuthShell";
import { BackToApp } from "./BackToApp";

export const metadata = { title: "Inloggad · Hilltop" };

/** Steg 3b (i webbläsaren): skickar tillbaka till Mac-appen. */
export default function DesktopDonePage() {
  return (
    <AuthShell>
      <Suspense>
        <BackToApp />
      </Suspense>
    </AuthShell>
  );
}
