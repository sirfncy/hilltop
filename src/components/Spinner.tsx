"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";
import { useT } from "./LocaleProvider";

/** Liten snurra – samma uttryck överallt när något laddas. */
export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={`animate-spin text-primary ${className}`} aria-hidden />;
}

/**
 * Läggs inuti en <Link>. Länken ser likadan ut medan sidan laddas – ingen text eller flik byts ut och
 * inget hoppar. I stället sätts `data-page-loading`, så att app-layouten tonar ned innehållet och visar
 * en snurra mitt över det (se `PageLoading`).
 */
export function LinkSpinner({ children }: { children?: React.ReactNode; /** Används inte längre */ size?: number }) {
  const { pending } = useLinkStatus();
  const tr = useT();
  return (
    <>
      {children}
      {pending && (
        <span data-page-loading role="status" className="sr-only">
          {tr("Laddar")}
        </span>
      )}
    </>
  );
}

/** Snurran över innehållet medan en ny sida eller flik laddas. Syns bara när något i appen har `data-page-loading`. */
export function PageLoading() {
  return (
    <div
      data-route-spinner
      aria-hidden
      className="pointer-events-none sticky top-0 z-20 h-0 opacity-0 transition-opacity duration-150 group-has-[[data-page-loading]]/app:opacity-100 group-has-[[data-page-loading]]/app:delay-150"
    >
      <div className="flex justify-center pt-[min(40vh,18rem)]">
        <span className="grid size-11 place-items-center rounded-full border border-line bg-surface shadow-float">
          <Loader2 size={20} className="animate-spin text-primary" />
        </span>
      </div>
    </div>
  );
}
