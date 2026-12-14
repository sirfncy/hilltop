import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * Antal olästa i Inbox som gäller direkt i sidomenyn.
 * Inbox rapporterar hit när kort blir sedda eller rensas, så att pricken vid
 * Inbox släcks på en gång – även i demoläget, där servern aldrig räknar om.
 * När servern skickar ett nytt antal tar det över igen.
 */
let live: number | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function setInboxUnread(n: number | null) {
  if (live === n) return;
  live = n;
  listeners.forEach((l) => l());
}

/** Antalet att visa: Inbox senaste besked om det finns, annars serverns. */
export function useInboxUnread(fromServer: number) {
  const value = useSyncExternalStore(subscribe, () => live, () => null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setInboxUnread(null); // servern har räknat om – lita på den
  }, [fromServer]);
  return value ?? fromServer;
}

/**
 * Kort som blivit sedda i den här fliken. Inbox kan visas från webbläsarens minne (upp till 30 s gammalt),
 * och då ska kort man redan hovrat över inte lysa igen.
 */
export const seenThisSession = new Set<string>();
