"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { InboxGoogle } from "@/lib/data/inbox";

/**
 * Mejl och inbjudningar från Google kommer en stund efter resten av Inbox. Flödet ligger i privat cache
 * (så att det kan förhämtas), medan Google-delen hämtas vid varje besök och lämnas över hit när den är framme.
 */
const Ctx = createContext<{ value: InboxGoogle | null; set: (g: InboxGoogle) => void }>({ value: null, set: () => {} });

export function InboxGoogleProvider({ children }: { children: ReactNode }) {
  const [value, set] = useState<InboxGoogle | null>(null);
  return <Ctx.Provider value={{ value, set }}>{children}</Ctx.Provider>;
}

/** Google-korten när de har kommit, annars null. */
export function useInboxGoogle() {
  return useContext(Ctx).value;
}

/** Renderas av servern när Google har svarat och lämnar över korten till flödet. */
export function ProvideInboxGoogle({ google }: { google: InboxGoogle }) {
  const { set } = useContext(Ctx);
  useEffect(() => set(google), [google, set]);
  return null;
}
