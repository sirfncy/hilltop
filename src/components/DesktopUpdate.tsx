"use client";

import { useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { useT } from "@/components/LocaleProvider";
import { isDesktopApp, pendingDesktopUpdate, restartDesktopApp } from "@/lib/desktop";

/**
 * Bara i Mac-appen: när appen har laddat ner en ny version (i bakgrunden) visas en liten ruta
 * uppe i mitten med "Starta om". Appen meddelar med händelsen "hilltop-update-ready".
 */
export function DesktopUpdate() {
  const tr = useT();
  const [version, setVersion] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!isDesktopApp()) return;
    const check = () => void pendingDesktopUpdate().then(setVersion);
    check();
    window.addEventListener("hilltop-update-ready", check);
    return () => window.removeEventListener("hilltop-update-ready", check);
  }, []);

  if (!version || dismissed) return null;
  return (
    <div role="status" className="fixed left-1/2 top-4 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-line bg-surface py-1.5 pl-4 pr-1.5 text-sm shadow-float">
      <span className="text-ink-2">{tr("Hilltop {version} är installerad", { version })}</span>
      <button
        type="button"
        onClick={restartDesktopApp}
        className="inline-flex h-[34px] items-center gap-1.5 rounded-full bg-primary px-3 font-medium text-on-primary hover:bg-primary-hover"
      >
        <RefreshCw size={14} aria-hidden />
        {tr("Starta om")}
      </button>
      <button type="button" onClick={() => setDismissed(true)} aria-label={tr("Senare")} className="rounded-full p-1.5 text-muted hover:bg-subtle hover:text-ink">
        <X size={15} />
      </button>
    </div>
  );
}
