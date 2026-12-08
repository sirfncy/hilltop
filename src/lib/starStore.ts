import { useSyncExternalStore } from "react";

/**
 * Stjärnmarkeringar som gäller direkt i sidomenyn, innan servern hunnit svara.
 * StarButton lägger in en markering här; Sidebar slår ihop den med serverns lista
 * och tömmer den när servern hunnit ikapp.
 */
type Override = { name: string; starred: boolean };
let overrides: ReadonlyMap<string, Override> = new Map();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setStarOverride(id: string, name: string, starred: boolean) {
  overrides = new Map(overrides).set(id, { name, starred });
  emit();
}

export function clearStarOverride(id: string) {
  if (!overrides.has(id)) return;
  const next = new Map(overrides);
  next.delete(id);
  overrides = next;
  emit();
}

/** Ta bort markeringar som servern nu är överens om. */
export function reconcileStarOverrides(serverIds: Set<string>) {
  const next = new Map([...overrides].filter(([id, o]) => serverIds.has(id) !== o.starred));
  if (next.size === overrides.size) return;
  overrides = next;
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const empty: ReadonlyMap<string, Override> = new Map();

export function useStarOverrides() {
  return useSyncExternalStore(subscribe, () => overrides, () => empty);
}
