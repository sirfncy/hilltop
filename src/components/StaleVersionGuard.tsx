"use client";

import { useEffect } from "react";
import { reloadIfStaleVersion } from "@/lib/staleVersion";

/** Laddar om fliken om en sparning misslyckas för att appen publicerats om sedan sidan öppnades. */
export function StaleVersionGuard() {
  useEffect(() => {
    const onRejection = (e: PromiseRejectionEvent) => {
      if (reloadIfStaleVersion(e.reason)) e.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    return () => window.removeEventListener("unhandledrejection", onRejection);
  }, []);
  return null;
}
