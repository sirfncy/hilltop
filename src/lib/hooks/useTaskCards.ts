"use client";

import { useState } from "react";
import { createEpic, moveTaskToColumn, updateTask, type TaskPatch } from "@/lib/actions/tasks";
import type { EpicColor } from "@/lib/epicColors";
import type { BoardCard, Epic, Person, StatusColumn } from "@/lib/types";

/**
 * Lokal kopia av tasks och epics som ändras direkt i gränssnittet och sparas i bakgrunden.
 * Går en sparning fel återställs kortet och ett felmeddelande visas.
 */
export function useTaskCards(serverCards: BoardCard[], serverEpics: Epic[], people: Person[]) {
  const [cards, setCards] = useState(serverCards);
  const [prevServerCards, setPrevServerCards] = useState(serverCards);
  const [epics, setEpics] = useState(serverEpics);
  const [prevServerEpics, setPrevServerEpics] = useState(serverEpics);
  const [error, setError] = useState<string | null>(null);

  // Ny data från servern (efter sparning) ersätter den lokala kopian.
  if (serverCards !== prevServerCards) {
    setPrevServerCards(serverCards);
    setCards(serverCards);
  }
  if (serverEpics !== prevServerEpics) {
    setPrevServerEpics(serverEpics);
    setEpics(serverEpics);
  }

  async function patch(cardId: string, change: TaskPatch) {
    const before = cards;
    const assignee = change.assignee_id !== undefined ? people.find((p) => p.id === change.assignee_id) : undefined;
    const epic = change.epic_id !== undefined ? epics.find((e) => e.id === change.epic_id) : undefined;
    setCards((prev) =>
      prev.map((c) =>
        c.id !== cardId
          ? c
          : {
              ...c,
              ...(change.title !== undefined && { title: change.title }),
              ...(change.estimate_hours !== undefined && { estimate_hours: change.estimate_hours }),
              ...(change.assignee_id !== undefined && {
                assignee_id: change.assignee_id,
                assignee_name: assignee ? (assignee.full_name ?? assignee.email) : null,
                assignee_seen_at: null, // uppdateras från servern
              }),
              ...(change.epic_id !== undefined && { epic_id: change.epic_id, epic_name: epic?.name ?? null }),
            },
      ),
    );
    const res = await updateTask(cardId, change);
    if (res.error) {
      setCards(before);
      setError(res.error);
    } else {
      setError(null);
    }
  }

  /** Byter status = flyttar kortet sist i vald kolumn. */
  async function move(cardId: string, column: StatusColumn) {
    const before = cards;
    setCards((prev) => {
      const last = Math.max(-1, ...prev.filter((c) => c.board_column_id === column.id).map((c) => c.sort_order));
      return prev.map((c) =>
        c.id !== cardId ? c : { ...c, board_column_id: column.id, sort_order: last + 1, status: column.task_status ?? c.status },
      );
    });
    const res = await moveTaskToColumn(cardId, column.id);
    if (res.error) {
      setCards(before);
      setError(res.error);
    } else {
      setError(null);
    }
  }

  async function addEpic(projectId: string, name: string, color?: EpicColor): Promise<Epic | null> {
    const res = await createEpic(projectId, name, color);
    if (res.error || !res.epic) {
      setError(res.error ?? "Epicen kunde inte skapas.");
      return null;
    }
    const epic = res.epic;
    setEpics((prev) =>
      prev.some((e) => e.id === epic.id) ? prev : [...prev, epic].sort((a, b) => a.name.localeCompare(b.name, "sv")),
    );
    return epic;
  }

  return { cards, setCards, epics, patch, move, addEpic, error, setError };
}

/** Sortering: kort med epic först (epicens namn A–Ö), sedan utan epic. */
export function byEpic(a: BoardCard, b: BoardCard) {
  if (!a.epic_name !== !b.epic_name) return a.epic_name ? -1 : 1;
  return (a.epic_name ?? "").localeCompare(b.epic_name ?? "", "sv");
}
