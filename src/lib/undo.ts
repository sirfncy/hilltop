/**
 * Ångra-raden längst ner (components/UndoBar.tsx). Anropa showUndo efter något som redan är gjort
 * och som går att göra ogjort – flytta, markera klart – i stället för att fråga i förväg.
 *
 * - undo: körs om man trycker Ångra.
 * - commit (valfri): för sådant som inte går att få tillbaka (ta bort). Då väntar man med själva
 *   borttagningen tills raden försvinner, och den körs också om man lämnar sidan innan dess.
 */
export type UndoItem = { id: number; message: string; undo: () => void | Promise<unknown>; commit?: () => void | Promise<unknown> };

type Listener = (item: UndoItem | null) => void;
let current: UndoItem | null = null;
let listener: Listener | null = null;
let next = 1;

export function showUndo(message: string, undo: UndoItem["undo"], commit?: UndoItem["commit"]) {
  settleUndo(); // en ny rad ersätter den gamla, som då gäller
  current = { id: next++, message, undo, commit };
  listener?.(current);
}

/** Raden försvinner utan att man ångrat: det som väntade görs nu. */
export function settleUndo() {
  const item = current;
  current = null;
  listener?.(null);
  void item?.commit?.();
}

export function runUndo() {
  const item = current;
  current = null;
  listener?.(null);
  void item?.undo();
}

export function onUndoChange(fn: Listener | null) {
  listener = fn;
  fn?.(current);
}
