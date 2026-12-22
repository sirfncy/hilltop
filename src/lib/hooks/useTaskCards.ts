"use client";

import { useCallback, useRef, useState } from "react";
import { createEpic, moveTaskToColumn, moveTasksToColumns, setSubtaskDone, updateTask, updateTasks, type ManyResult, type TaskPatch } from "@/lib/actions/tasks";
import { setTaskSprint, setTasksBacklog, setTasksSprint } from "@/lib/actions/projectExtras";
import type { EpicColor } from "@/lib/epicColors";
import type { BoardCard, Epic, Person, StatusColumn, TaskDetail, TaskRef } from "@/lib/types";
import { useT } from "@/components/LocaleProvider";
import { safeAction } from "@/lib/safeAction";

/**
 * Samlar ändringar som görs i samma ögonblick (flera markerade ärenden) till ett enda anrop till
 * servern. Annars hämtas sidan om en gång per ärende, och de som inte hunnit sparas hoppar tillbaka
 * till sitt gamla värde en stund. Svaret per ärende: felmeddelandet, eller inget om det gick bra.
 */
function useBatch<T extends { id: string }>(send: (items: T[]) => Promise<ManyResult>) {
  const queue = useRef<{ item: T; done: (error?: string) => void }[]>([]);
  return useCallback(
    (item: T) =>
      new Promise<string | undefined>((done) => {
        queue.current.push({ item, done });
        if (queue.current.length > 1) return; // skickas redan med i den här omgången
        queueMicrotask(async () => {
          const batch = queue.current;
          queue.current = [];
          const res = await safeAction(send(batch.map((b) => b.item)));
          const failed = (b: (typeof batch)[number]) => Boolean(res.error && (!res.failed || res.failed.includes(b.item.id)));
          // De som gick bra först, så att ett fel inte hinner suddas ut av ett lyckat ärende i samma omgång
          for (const b of batch) if (!failed(b)) b.done();
          for (const b of batch) if (failed(b)) b.done(res.error);
        });
      }),
    [send],
  );
}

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
  const savePatch = useBatch(updateTasks);
  const saveMove = useBatch(moveTasksToColumns);
  const saveSprint = useBatch(setTasksSprint);
  const saveBacklog = useBatch(setTasksBacklog);
  /** Efter en sparning: kortet tillbaka och felet visas om det inte gick. */
  const settle = (failed: string | undefined, before: BoardCard | undefined) => {
    if (failed) restore(before);
    setError(failed ?? null);
    return failed;
  };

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
    return settle(await savePatch({ id: cardId, patch: change }), before);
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
    return settle(await saveMove({ id: cardId, columnId: column.id }), before);
  }

  /** Flyttar ett ärende till en sprint (null = backloggen). Aktiv sprint = brädet. */
  async function setSprint(cardId: string, sprintId: string | null) {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, sprint_id: sprintId } : c)));
    return settle(await saveSprint({ id: cardId, projectId: card.project_id, sprintId }), card);
  }

  /** Löpande kunder: flyttar ett ärende mellan brädet och backloggen. */
  async function setBacklog(cardId: string, inBacklog: boolean) {
    const card = cards.find((c) => c.id === cardId);
    if (!card) return;
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, in_backlog: inBacklog } : c)));
    return settle(await saveBacklog({ id: cardId, projectId: card.project_id, inBacklog }), card);
  }

  async function addEpic(projectId: string, name: string, color?: EpicColor): Promise<Epic | null> {
    const res = await safeAction(createEpic(projectId, name, color));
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

  /** Sparade ett ärende utanför listan: tillbaka till det gamla och visa felet om det inte gick. */
  const settleStub = (failed: string | undefined, before: BoardCard) => {
    if (failed) setStub((s) => (s?.id === before.id ? before : s));
    setError(failed ?? null);
    return failed;
  };

  /** Props till TaskPanel för det öppna ärendet. Svaren är felmeddelandet, eller inget om det gick bra. */
  const panel = openCard && {
    card: openCard,
    onPatch: async (change: TaskPatch) => {
      if (openCard !== stub) return patch(openCard.id, change);
      setStub({ ...openCard, ...change } as BoardCard);
      return settleStub((await safeAction(updateTask(openCard.id, change))).error, openCard);
    },
    onMove: async (column: StatusColumn) => {
      if (openCard !== stub) return move(openCard.id, column);
      setStub({ ...openCard, status: column.task_status ?? openCard.status, board_column_id: column.id || openCard.board_column_id });
      // Riktig kolumn: flytta dit (så "Pågår" blir pågår). Annars bara klar/inte klar.
      const res = column.id
        ? await safeAction(moveTaskToColumn(openCard.id, column.id))
        : await safeAction(setSubtaskDone(openCard.id, column.task_status === "done"));
      return settleStub(res.error, openCard);
    },
    onOpenTask: (ref: TaskRef) => openTask(ref),
    // Deluppgifter och länkade ärenden öppnas från en kort rad – fyll på med det riktiga när ärendet har hämtats
    onDetail: (d: TaskDetail) => {
      if (openCard !== stub) return;
      setStub((s) =>
        s && s.id === d.id
          ? { ...s, priority: d.priority, due_date: d.due_date, epic_id: d.epic_id, estimate_hours: d.estimate_hours, time_spent: d.time_spent, sprint_id: d.sprint_id, board_column_id: d.board_column_id ?? "" }
          : s,
      );
    },
    onSetSprint: async (sprintId: string | null) => {
      if (openCard !== stub) return setSprint(openCard.id, sprintId);
      const res = await safeAction(setTaskSprint(openCard.project_id, openCard.id, sprintId));
      return settleStub(res.error, openCard);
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
