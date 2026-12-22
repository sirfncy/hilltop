/**
 * Påbörjade kommentarer per person och ärende, så att texten finns kvar när panelen stängs eller sidan
 * laddas om. Lever så länge fliken är öppen. Går sessionStorage inte att använda räcker minnet.
 */
const drafts = new Map<string, string>();
const keyOf = (meId: string | null, taskId: string) => `hilltop-draft:${meId ?? "me"}:${taskId}`;

export function readDraft(meId: string | null, taskId: string): string {
  const key = keyOf(meId, taskId);
  const kept = drafts.get(key);
  if (kept !== undefined) return kept;
  try {
    return window.sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function saveDraft(meId: string | null, taskId: string, text: string) {
  const key = keyOf(meId, taskId);
  drafts.set(key, text);
  try {
    if (text) window.sessionStorage.setItem(key, text);
    else window.sessionStorage.removeItem(key);
  } catch {
    // lagringen är full eller avstängd – utkastet finns kvar i minnet
  }
}
