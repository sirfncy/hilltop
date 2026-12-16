"use client";

import { useState } from "react";
import { createEpic, moveTaskToColumn, setSubtaskDone, updateTask, type TaskPatch } from "@/lib/actions/tasks";
import { setTaskBacklog, setTaskSprint } from "@/lib/actions/projectExtras";
import type { EpicColor } from "@/lib/epicColors";
import type { BoardCard, Epic, Person, StatusColumn, TaskRef } from "@/lib/types";
import { useT } from "@/components/LocaleProvider";

/**
 * Lokal kopia av tasks och epics som ändras direkt i gränssnittet och sparas i bakgrunden.
 * Går en sparning fel återställs kortet och ett felmeddelande visas.
 */
export function useTaskCards(
  serverCards: BoardCard[],
  serverEpics: Epic[],
  people: Person[],
  initialOpen: (TaskRef & { project_id: string | null }) | null = null,
) {
  const tr = useT();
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

  /**
   * Återställer bara det kort som misslyckades – inte hela listan – så att andra
   * ändringar som hann sparas under tiden inte försvinner från skärmen.
   */
  function restore(previous: BoardCard | undefined) {
    if (!previous) return;
    setCards((prev) => prev.map((c) => (c.id === previous.id ? previous : c)));
  }

  async function patch(cardId: string, change: TaskPatch) {
    const before = cards.find((c) => c.id === cardId);
    const assignee = change.assignee_id !== undefined ? people.find((p) => p.id === change.assignee_id) : undefined;
    const epic = change.epic_id !== undefined ? epics.find((e) => e.id === change.epic_id) : undefined;
    setCards((prev) =>
      prev.map((c) =>
        c.id !== cardId
          ? c
          : {
              ...c,
              ...(change.title !== undefined && { title: change.title }),
              ...(change.estimate_hours !== undefined && { estimate_hours: change.estimate_hours, estimate_by_ai: false }),
              ...(change.assignee_id !== undefined && {
                assignee_id: change.assignee_id,
                assignee_name: assignee ? (assignee.full_name ?? assignee.email) : null,
                assignee_seen_at: null, // uppdateras från servern
              }),
              ...(change.epic_id !== undefined && { epic_id: change.epic_id, epic_name: epic?.name ?? null }),
              ...(change.priority !== undefined && { priority: change.priority }),
              ...(change.due_date !== undefined && { due_date: change.due_date }),
            },
      ),
    );
    const res = await updateTask(cardId, change);
    if (res.error) {
      restore(before);
      setError(res.error);
    } else {
      setError(null);
    }
  }

  /** Byter status = flyttar kortet sist i vald kolumn. */
  async function move(cardId: string, column: StatusColumn) {
    const before = cards.find((c) => c.id === cardId);
    setCards((prev) => {
      const last = Math.max(-1, ...prev.filter((c) => c.board_column_id === column.id).map((c) => c.sort_order));
      return prev.map((c) =>
        c.id !== cardId ? c : { ...c, board_column_id: column.id, sort_order: last + 1, status: column.task_status ?? c.status },
      );
    });
    const res = await moveTaskToColumn(cardId, column.id);
    if (res.error) {
      restore(before);
      setError(res.error);
    } else {
      setError(null);
    }
  }

  /** Flyttar ett ärende till en sprint (null = backloggen). Aktiv sprint = brädet. */
  async function setSprint(cardId: string, sprintId: string | null) {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, sprint_id: sprintId } : c)));
    const res = await setTaskSprint(card.project_id, cardId, sprintId);
    if (res.error) {
      restore(card);
      setError(res.error);
    } else setError(null);
  }

  /** Löpande kunder: flyttar ett ärende mellan brädet och backloggen. */
  async function setBacklog(cardId: string, inBacklog: boolean) {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, in_backlog: inBacklog } : c)));
    const res = await setTaskBacklog(card.project_id, cardId, inBacklog);
    if (res.error) {
      restore(card);
      setError(res.error);
    } else setError(null);
  }

  async function addEpic(projectId: string, name: string, color?: EpicColor): Promise<Epic | null> {
    const res = await createEpic(projectId, name, color);
    if (res.error || !res.epic) {
      setError(res.error ?? tr("Epicen kunde inte skapas."));
      return null;
    }
    const epic = res.epic;
    setEpics((prev) =>
      prev.some((e) => e.id === epic.id) ? prev : [...prev, epic].sort((a, b) => a.name.localeCompare(b.name, "sv")),
    );
    return epic;
  }

  // ---------- Panelen: vilket ärende som är öppet ----------
  const [openId, setOpenId] = useState<string | null>(initialOpen?.id ?? null);
  // Ärende som inte finns i listan (deluppgift, länkat ärende) – öppnas i panelen ändå
  const [stub, setStub] = useState<BoardCard | null>(() =>
    initialOpen && !serverCards.some((c) => c.id === initialOpen.id) ? refToCard(initialOpen, initialOpen.project_id ?? "", people) : null,
  );
  const openCard = cards.find((c) => c.id === openId) ?? (stub?.id === openId ? stub : null);

  function openTask(ref: TaskRef, fallbackProjectId: string | null = null) {
    if (!cards.some((c) => c.id === ref.id)) setStub(refToCard(ref, openCard?.project_id ?? fallbackProjectId ?? "", people));
    setOpenId(ref.id);
  }

  /** Props till TaskPanel för det öppna ärendet. */
  const panel = openCard && {
    card: openCard,
    onPatch: async (change: TaskPatch) => {
      if (openCard !== stub) return patch(openCard.id, change);
      setStub({ ...openCard, ...change } as BoardCard);
      const res = await updateTask(openCard.id, change);
      if (res.error) setError(res.error);
    },
    onMove: async (column: StatusColumn) => {
      if (openCard !== stub) return move(openCard.id, column);
      const previous = openCard;
      setStub({ ...openCard, status: column.task_status ?? openCard.status });
      // Riktig kolumn: flytta dit (så "Pågår" blir pågår). Annars bara klar/inte klar.
      const res = column.id
        ? await moveTaskToColumn(openCard.id, column.id)
        : await setSubtaskDone(openCard.id, column.task_status === "done");
      if (res.error) {
        setStub(previous);
        setError(res.error);
      }
    },
    onOpenTask: (ref: TaskRef) => openTask(ref),
    onSetSprint: async (sprintId: string | null) => {
      if (openCard !== stub) return setSprint(openCard.id, sprintId);
      const res = await setTaskSprint(openCard.project_id, openCard.id, sprintId);
      if (res.error) setError(res.error);
    },
    onClose: () => {
      setOpenId(null);
      setStub(null);
    },
  };

  return { cards, setCards, epics, patch, move, setSprint, setBacklog, addEpic, error, setError, openId, setOpenId, openCard, panel };
}

/** Ett ärende utanför listan som kort, så att panelen kan visa det. */
function refToCard(ref: TaskRef, projectId: string, people: Person[]): BoardCard {
  const person = people.find((p) => p.id === ref.assignee_id);
  return {
    id: ref.id,
    key: ref.key,
    title: ref.title,
    project_id: projectId,
    board_column_id: "",
    sort_order: 0,
    list_order: null,
    status: ref.status,
    source: "manual",
    estimate_hours: ref.estimate_hours ?? null,
    due_date: null,
    assignee_id: ref.assignee_id ?? null,
    assignee_name: person ? (person.full_name ?? person.email) : null,
    epic_id: null,
    epic_name: null,
    assignee_seen_at: null,
    time_spent: 0,
    sprint_id: null,
    priority: "medium",
    ai_generated: false,
    subtasks: { total: 0, done: 0, hours: 0 },
  };
}

/** Sortering: kort med epic först (epicens namn A–Ö), sedan utan epic. */
export function byEpic(a: BoardCard, b: BoardCard) {
  if (!a.epic_name !== !b.epic_name) return a.epic_name ? -1 : 1;
  return (a.epic_name ?? "").localeCompare(b.epic_name ?? "", "sv");
}
