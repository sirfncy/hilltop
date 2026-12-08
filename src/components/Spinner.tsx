"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";
import { useT } from "./LocaleProvider";

/** Liten snurra – samma uttryck överallt när något laddas. */
export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={`animate-spin text-primary ${className}`} aria-hidden />;
}

/**
 * Läggs inuti en <Link>. Medan sidan som länken pekar på laddas byts `children` (oftast ikonen) mot en snurra.
 * `data-page-loading` gör att hela innehållsytan tonas ned (se app-layouten), så man ser att något händer.
 */
export function LinkSpinner({ children, size = 16 }: { children?: React.ReactNode; size?: number }) {
  const { pending } = useLinkStatus();
  const tr = useT();
  return pending ? <Loader2 size={size} className="animate-spin text-primary" data-page-loading role="status" aria-label={tr("Laddar")} /> : <>{children}</>;
}

/** Snurra som visas bredvid en länktext (när det inte finns någon ikon att byta ut). */
export function LinkDot() {
  const { pending } = useLinkStatus();
  const tr = useT();
  return pending ? <Loader2 size={13} className="animate-spin text-primary" data-page-loading role="status" aria-label={tr("Laddar")} /> : null;
}
