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
  patch: (cardId: string, change: TaskPatch) => Promise<unknown>;
  move: (cardId: string, column: StatusColumn) => Promise<unknown>;
};

/**
 * Ändra flera ärenden på en gång. Status väljs på namn: varje ärende flyttas till kolumnen med det
 * namnet på sin egen kunds bräde (ärendena kan höra till olika kunder i Mitt arbete).
 */
function useBulkEdit({ patch, move }: Edit) {
  const [columns, setColumns] = useState<Record<string, StatusColumn[]>>({});
  const projectsOf = (list: BoardCard[]) => [
    ...new Set(list.map((c) => c.project_id)),
  ];
  /** Hämtar kolumnerna för de kunder som saknas. */
  const loadStatuses = (list: BoardCard[]) => {
    const missing = projectsOf(list).filter((p) => !columns[p]);
    if (missing.length)
      void Promise.all(
        missing.map((p) => loadColumns(p).then((c) => [p, c] as const)),
      ).then((got) =>
        setColumns((prev) => ({
          ...prev,
          ...Object.fromEntries(got.filter(([, c]) => c.length > 0)),
        })),
      );
  };
  /** Statusar som finns hos alla ärendenas kunder. null = hämtas fortfarande. */
  const statusNames = (list: BoardCard[]) => {
    const ids = projectsOf(list);
    if (!ids.length || !ids.every((p) => columns[p])) return null;
    return columns[ids[0]]
      .map((c) => c.name)
      .filter((name) =>
        ids.every((p) => columns[p].some((c) => c.name === name)),
      );
  };
  const each = (
    list: BoardCard[],
    run: (c: BoardCard) => Promise<unknown> | null,
  ) => Promise.all(list.map(run));
  return {
    loadStatuses,
    statusNames,
    assign: (list: BoardCard[], assignee_id: string | null) =>
      each(list, (c) =>
        c.assignee_id === assignee_id ? null : patch(c.id, { assignee_id }),
      ),
    setPriority: (list: BoardCard[], priority: Priority) =>
      each(list, (c) =>
        c.priority === priority ? null : patch(c.id, { priority }),
      ),
    setStatus: (list: BoardCard[], name: string) =>
      each(list, (c) => {
        const to = columns[c.project_id]?.find((x) => x.name === name);
        return to && to.id !== c.board_column_id ? move(c.id, to) : null;
      }),
  };
}

/**
 * Markera flera ärenden i en lista (Cmd/Ctrl- eller Skift-klick, eller Markera i högerklicksmenyn)
 * och ändra alla på en gång i raden längst ner. Ger `selected` och `select` till raderna, `openMenu`
 * till radernas onContextMenu och `bar` – raden med Tilldela, Status och Prioritet (plus egna knappar
 * via `extra`, t.ex. Flytta) tillsammans med högerklicksmenyn, som alltid gäller ett ärende.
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
  people: Person[];
  extra?: (picked: BoardCard[], done: () => void) => React.ReactNode;
  meId?: string | null;
  onOpen?: (id: string) => void;
  /** Egna val sist i högerklicksmenyn, t.ex. Skicka till backlog */
  menuExtra?: (card: BoardCard) => TaskMenuAction[];
}) {
  const tr = useT();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  /** Efter en ändring: avmarkera. */
  const clear = useCallback(() => setSelected(new Set()), []);
  const edit = useBulkEdit({ patch, move });
  // Bara rader som syns: det som filtrerats bort ska inte ändras i smyg
  const shown = new Set(visibleIds);
  const picked = cards.filter((c) => selected.has(c.id) && shown.has(c.id));

  const select = (id: string, range: boolean) => {
    const from =
      range && anchor.current ? visibleIds.indexOf(anchor.current) : -1;
    const to = visibleIds.indexOf(id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (from !== -1 && to !== -1)
        visibleIds
          .slice(Math.min(from, to), Math.max(from, to) + 1)
          .forEach((x) => next.add(x));
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchor.current = id;
  };

  // ---------- Högerklicksmenyn ----------
  const [at, setAt] = useState<{
    x: number;
    y: number;
    card: BoardCard;
  } | null>(null);
  const closeMenu = useCallback(() => setAt(null), []);
  const openMenu = (e: React.MouseEvent, card: BoardCard) => {
    e.preventDefault();
    // Flera markerade: raden längst ner har redan alla val, så högerklick på dem öppnar ingen meny till
    if (picked.length > 1 && picked.some((c) => c.id === card.id)) return;
    // Öppnad med tangentbordet (menytangenten / Skift+F10): menyn hamnar vid raden i stället för i hörnet
    const box =
      e.clientX === 0 && e.clientY === 0
        ? (e.currentTarget as HTMLElement).getBoundingClientRect()
        : null;
    setAt({
      x: box ? box.left + 24 : e.clientX,
      y: box ? box.top + 24 : e.clientY,
      card,
    });
  };
  // Kortet som det ser ut nu (menyn kan stå öppen medan en ändring sparas)
  const menuCard = at && (cards.find((c) => c.id === at.card.id) ?? at.card);

  const bar = (
    <>
      {at && menuCard && (
        <TaskMenu
          x={at.x}
          y={at.y}
          card={menuCard}
          people={people}
          meId={meId}
          statusNames={edit.statusNames([menuCard])}
          onLoadStatuses={() => edit.loadStatuses([menuCard])}
          onClose={closeMenu}
          onOpen={onOpen && (() => onOpen(menuCard.id))}
          selected={selected.has(menuCard.id)}
          onToggleSelect={() => select(menuCard.id, false)}
          onAssign={(id) => void edit.assign([menuCard], id)}
          onStatus={(name) => void edit.setStatus([menuCard], name)}
          onPriority={(p) => void edit.setPriority([menuCard], p)}
          extra={menuExtra?.(menuCard)}
        />
      )}
      {picked.length > 0 && (
        <SelectionBar
          count={picked.length}
          onClear={clear}
          onSelectAll={
            picked.length < visibleIds.length
              ? () => setSelected(new Set(visibleIds))
              : undefined
          }
        >
          {extra?.(picked, clear)}
          <SelectionMenu
            label={tr("Tilldela")}
            icon={<UserRound size={14} aria-hidden />}
            items={[
              ...people.map((p) => ({
                id: p.id as string | null,
                label: p.full_name ?? p.email ?? "",
              })),
              { id: null, label: tr("Ingen") },
            ]}
            onPick={(id) => void edit.assign(picked, id).then(clear)}
          />
          <SelectionMenu
            label={tr("Status")}
            icon={<CircleDot size={14} aria-hidden />}
            items={
              edit
                .statusNames(picked)
                ?.map((name) => ({ id: name, label: tr(name) })) ?? null
            }
            empty={tr("Ärendena har inga gemensamma statusar.")}
            onOpen={() => edit.loadStatuses(picked)}
            onPick={(name) => void edit.setStatus(picked, name).then(clear)}
          />
          <SelectionMenu
            label={tr("Prioritet")}
            icon={<Flag size={14} aria-hidden />}
            items={PRIORITIES.map((p) => ({
              id: p as string,
              label: tr(PRIORITY_LABEL[p]),
            }))}
            onPick={(p) =>
              void edit.setPriority(picked, p as Priority).then(clear)
            }
          />
        </SelectionBar>
      )}
    </>
  );

  return { selected, select, bar, openMenu };
}
