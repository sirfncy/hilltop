"use client";

import { useCallback, useRef, useState } from "react";
import { CircleDot, UserRound } from "lucide-react";
import { SelectionBar, SelectionMenu } from "@/components/SelectionBar";
import { loadColumns } from "@/components/TaskTable";
import { useT } from "@/components/LocaleProvider";
import type { TaskPatch } from "@/lib/actions/tasks";
import type { BoardCard, Person, StatusColumn } from "@/lib/types";

/**
 * Markera flera ärenden i en lista (Cmd/Ctrl- eller Skift-klick) och ändra alla på en gång.
 * Ger `selected` och `select` till raderna och `bar` – raden längst ner med Tilldela och Status
 * (plus egna menyer via `extra`, t.ex. Flytta).
 */
export function useTaskSelection({
  cards,
  visibleIds,
  people,
  patch,
  move,
  extra,
}: {
  cards: BoardCard[];
  /** Raderna i den ordning de visas – för Skift-klick */
  visibleIds: string[];
  people: Person[];
  patch: (cardId: string, change: TaskPatch) => Promise<unknown>;
  move: (cardId: string, column: StatusColumn) => Promise<unknown>;
  extra?: (picked: BoardCard[], done: () => void) => React.ReactNode;
}) {
  const tr = useT();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const clear = useCallback(() => setSelected(new Set()), []);
  // Kolumnerna per projekt (markeringen kan spänna över flera kunder i Mitt arbete)
  const [columns, setColumns] = useState<Record<string, StatusColumn[]> | null>(null);
  // Bara rader som syns: det som filtrerats bort ska inte ändras i smyg
  const shown = new Set(visibleIds);
  const picked = cards.filter((c) => selected.has(c.id) && shown.has(c.id));
  const projectIds = [...new Set(picked.map((c) => c.project_id))];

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
  const assign = (assigneeId: string | null) => {
    void Promise.all(picked.map((c) => patch(c.id, { assignee_id: assigneeId }))).then(done);
  };
  // Status väljs på namn: varje ärende flyttas till kolumnen med det namnet på sin egen kunds bräde
  const known = columns && projectIds.every((p) => columns[p]);
  const statusNames = known
    ? (columns[projectIds[0]] ?? []).map((c) => c.name).filter((name) => projectIds.every((p) => columns[p].some((c) => c.name === name)))
    : null;
  const setStatus = (name: string) => {
    if (!columns) return;
    void Promise.all(
      picked.map((c) => {
        const to = columns[c.project_id]?.find((x) => x.name === name);
        return to ? move(c.id, to) : null;
      }),
    ).then(done);
  };

  const bar =
    picked.length > 0 ? (
      <SelectionBar count={picked.length} onClear={clear}>
        {extra?.(picked, done)}
        <SelectionMenu
          label={tr("Tilldela")}
          icon={<UserRound size={14} aria-hidden />}
          items={[...people.map((p) => ({ id: p.id as string | null, label: p.full_name ?? p.email ?? "" })), { id: null, label: tr("Ingen") }]}
          onPick={assign}
        />
        <SelectionMenu
          label={tr("Status")}
          icon={<CircleDot size={14} aria-hidden />}
          items={statusNames?.map((name) => ({ id: name, label: tr(name) })) ?? null}
          empty={tr("Ärendena har inga gemensamma statusar.")}
          onOpen={() => {
            const missing = projectIds.filter((p) => !columns?.[p]);
            if (missing.length) void Promise.all(missing.map((p) => loadColumns(p).then((c) => [p, c] as const))).then((got) => setColumns((prev) => ({ ...prev, ...Object.fromEntries(got) })));
          }}
          onPick={setStatus}
        />
      </SelectionBar>
    ) : null;

  return { selected, select, bar };
}
