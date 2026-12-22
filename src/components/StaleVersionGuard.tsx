"use client";

import { useEffect } from "react";
import { reloadIfStaleVersion, watchVersion } from "@/lib/staleVersion";

/** Laddar om fliken när Hilltop har publicerats om sedan sidan öppnades (se staleVersion.ts). */
export function StaleVersionGuard() {
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent) => {
      if (reloadIfStaleVersion(e.reason)) e.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    const stopWatching = watchVersion();
    return () => {
      window.removeEventListener("unhandledrejection", onRejection);
      stopWatching();
    };
  }, []);
  return null;
}
