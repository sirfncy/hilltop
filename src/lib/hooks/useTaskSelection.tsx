"use client";

import { useCallback, useRef, useState } from "react";
import { CircleDot, Flag, UserRound } from "lucide-react";
import { SelectionBar, SelectionMenu } from "@/components/SelectionBar";
import { TaskMenu, type TaskMenuAction } from "@/components/TaskMenu";
import { PRIORITY_LABEL } from "@/components/TaskBits";
import { loadColumns } from "@/components/TaskTable";
import { useT } from "@/components/LocaleProvider";
import type { TaskPatch } from "@/lib/actions/tasks";
import type { BoardCard, Person, Priority, StatusColumn } from "@/lib/types";

const PRIORITIES: Priority[] = ["high", "medium", "low"];

type Edit = {
  people: Person[];
  patch: (cardId: string, change: TaskPatch) => Promise<unknown>;
  move: (cardId: string, column: StatusColumn) => Promise<unknown>;
};

/**
 * Ändra flera ärenden på en gång. Status väljs på namn: varje ärende flyttas till kolumnen med det
 * namnet på sin egen kunds bräde (ärendena kan höra till olika kunder i Mitt arbete).
 */
function useBulkEdit({ patch, move }: Edit) {
  const [columns, setColumns] = useState<Record<string, StatusColumn[]>>({});
  const projectsOf = (list: BoardCard[]) => [...new Set(list.map((c) => c.project_id))];
  /** Hämtar kolumnerna för de kunder som saknas. */
  const loadStatuses = (list: BoardCard[]) => {
    const missing = projectsOf(list).filter((p) => !columns[p]);
    if (missing.length) void Promise.all(missing.map((p) => loadColumns(p).then((c) => [p, c] as const))).then((got) => setColumns((prev) => ({ ...prev, ...Object.fromEntries(got) })));
  };
  /** Statusar som finns hos alla ärendenas kunder. null = hämtas fortfarande. */
  const statusNames = (list: BoardCard[]) => {
    const ids = projectsOf(list);
    if (!ids.length || !ids.every((p) => columns[p])) return null;
    return columns[ids[0]].map((c) => c.name).filter((name) => ids.every((p) => columns[p].some((c) => c.name === name)));
  };
  const each = (list: BoardCard[], run: (c: BoardCard) => Promise<unknown> | null) => Promise.all(list.map(run));
  return {
    loadStatuses,
    statusNames,
    assign: (list: BoardCard[], assignee_id: string | null) => each(list, (c) => (c.assignee_id === assignee_id ? null : patch(c.id, { assignee_id }))),
    setPriority: (list: BoardCard[], priority: Priority) => each(list, (c) => (c.priority === priority ? null : patch(c.id, { priority }))),
    setStatus: (list: BoardCard[], name: string) =>
      each(list, (c) => {
        const to = columns[c.project_id]?.find((x) => x.name === name);
        return to && to.id !== c.board_column_id ? move(c.id, to) : null;
      }),
  };
}

/**
 * Högerklicksmenyn för ärenden. `openMenu` kopplas till radens/kortets onContextMenu och `menu`
 * ritas ut någonstans i komponenten. `targetsOf` avgör vilka ärenden menyn gäller (t.ex. alla markerade).
 */
export function useTaskMenu({
  people,
  patch,
  move,
  meId,
  onOpen,
  extra,
  targetsOf,
  isSelected,
  toggleSelect,
  after,
}: Edit & {
  meId?: string | null;
  onOpen?: (id: string) => void;
  /** Egna val sist i menyn, t.ex. Skicka till backlog */
  extra?: (targets: BoardCard[]) => TaskMenuAction[];
  targetsOf?: (card: BoardCard) => BoardCard[];
  isSelected?: (id: string) => boolean;
  toggleSelect?: (id: string) => void;
  /** Körs när en ändring är gjord (t.ex. avmarkera) */
  after?: (targets: BoardCard[]) => void;
}) {
  const edit = useBulkEdit({ people, patch, move });
  const [at, setAt] = useState<{ x: number; y: number; card: BoardCard } | null>(null);

  const openMenu = (e: React.MouseEvent, card: BoardCard) => {
    e.preventDefault();
    // Öppnad med tangentbordet (menytangenten / Skift+F10): menyn hamnar vid raden i stället för i hörnet
    const box = e.clientX === 0 && e.clientY === 0 ? (e.currentTarget as HTMLElement).getBoundingClientRect() : null;
    setAt({ x: box ? box.left + 24 : e.clientX, y: box ? box.top + 24 : e.clientY, card });
  };

  let menu: React.ReactNode = null;
  if (at) {
    const targets = targetsOf?.(at.card) ?? [at.card];
    const then = () => after?.(targets);
    menu = (
      <TaskMenu
        x={at.x}
        y={at.y}
        targets={targets}
        people={people}
        meId={meId}
        statusNames={edit.statusNames(targets)}
        onLoadStatuses={() => edit.loadStatuses(targets)}
        onClose={() => setAt(null)}
        onOpen={onOpen && (() => onOpen(at.card.id))}
        selected={isSelected?.(at.card.id)}
        onToggleSelect={toggleSelect && (() => toggleSelect(at.card.id))}
        onAssign={(id) => void edit.assign(targets, id).then(then)}
        onStatus={(name) => void edit.setStatus(targets, name).then(then)}
        onPriority={(p) => void edit.setPriority(targets, p).then(then)}
        extra={extra?.(targets)}
      />
    );
  }
  return { openMenu, menu };
}

/**
 * Markera flera ärenden i en lista (Cmd/Ctrl- eller Skift-klick, eller Markera i högerklicksmenyn)
 * och ändra alla på en gång i raden längst ner. Högerklicksmenyn gäller alltid ett ärende. Ger `selected` och `select` till raderna, `openMenu` till radernas
 * onContextMenu och `bar` – raden längst ner med Tilldela, Status och Prioritet (plus egna menyer
 * via `extra`, t.ex. Flytta) tillsammans med högerklicksmenyn.
 */
export function useTaskSelection({
  cards,
  visibleIds,
  people,
  patch,
  move,
  extra,
  meId,
  onOpen,
  menuExtra,
}: Edit & {
  cards: BoardCard[];
  /** Raderna i den ordning de visas – för Skift-klick */
  visibleIds: string[];
  extra?: (picked: BoardCard[], done: () => void) => React.ReactNode;
  meId?: string | null;
  onOpen?: (id: string) => void;
  menuExtra?: (targets: BoardCard[], done: () => void) => TaskMenuAction[];
}) {
  const tr = useT();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const clear = useCallback(() => setSelected(new Set()), []);
  const edit = useBulkEdit({ people, patch, move });
  // Bara rader som syns: det som filtrerats bort ska inte ändras i smyg
  const shown = new Set(visibleIds);
  const picked = cards.filter((c) => selected.has(c.id) && shown.has(c.id));

  const select = (id: string, range: boolean) => {
    const from = range && anchor.current ? visibleIds.indexOf(anchor.current) : -1;
    const to = visibleIds.indexOf(id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (from !== -1 && to !== -1) visibleIds.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((x) => next.add(x));
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchor.current = id;
  };

  /** Efter en ändring: avmarkera. */
  const done = clear;
  const single = useTaskMenu({
    people,
    patch,
    move,
    meId,
    onOpen,
    isSelected: (id) => selected.has(id),
    toggleSelect: (id) => select(id, false),
    extra: menuExtra && ((targets) => menuExtra(targets, () => {})),
  });
  const menu = single.menu;
  // Flera markerade: raden längst ner har redan alla val, så högerklick på dem öppnar ingen meny till
  const openMenu = (e: React.MouseEvent, card: BoardCard) => {
    if (picked.length > 1 && picked.some((c) => c.id === card.id)) return e.preventDefault();
    single.openMenu(e, card);
  };

  const bar = (
    <>
      {menu}
      {picked.length > 0 && (
        <SelectionBar
          count={picked.length}
          onClear={clear}
          onSelectAll={picked.length < visibleIds.length ? () => setSelected(new Set(visibleIds)) : undefined}
        >
          {extra?.(picked, done)}
          <SelectionMenu
            label={tr("Tilldela")}
            icon={<UserRound size={14} aria-hidden />}
            items={[...people.map((p) => ({ id: p.id as string | null, label: p.full_name ?? p.email ?? "" })), { id: null, label: tr("Ingen") }]}
            onPick={(id) => void edit.assign(picked, id).then(done)}
          />
          <SelectionMenu
            label={tr("Status")}
            icon={<CircleDot size={14} aria-hidden />}
            items={edit.statusNames(picked)?.map((name) => ({ id: name, label: tr(name) })) ?? null}
            empty={tr("Ärendena har inga gemensamma statusar.")}
            onOpen={() => edit.loadStatuses(picked)}
            onPick={(name) => void edit.setStatus(picked, name).then(done)}
          />
          <SelectionMenu
            label={tr("Prioritet")}
            icon={<Flag size={14} aria-hidden />}
            items={PRIORITIES.map((p) => ({ id: p as string, label: tr(PRIORITY_LABEL[p]) }))}
            onPick={(p) => void edit.setPriority(picked, p as Priority).then(done)}
          />
        </SelectionBar>
      )}
    </>
  );

  return { selected, select, bar, openMenu };
}
