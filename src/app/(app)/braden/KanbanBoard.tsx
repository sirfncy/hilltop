"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { CalendarDays, Columns3, Download, ExternalLink, Layers, ListTree, MessageSquare, Plus, Table2, Undo2 } from "lucide-react";
import { AssigneeMenu, Avatar } from "@/components/AssigneeMenu";
import { PersonFilter, TaskSearch, matchesSearch } from "@/components/PersonFilter";
import { FilterMenu } from "@/components/FilterMenu";
import { EpicChip } from "@/components/EpicMenu";
import { SeenIcon, formatSeen } from "@/components/Seen";
import { TaskPanel } from "@/components/TaskPanel";
import { QuickCreate, type QuickTask } from "@/components/QuickCreate";
import { AiBadge, PRIORITY_LABEL, PriorityIcon, useClickOutside } from "@/components/TaskBits";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import { formatHours } from "@/lib/format";
import type { BoardCard, BoardColumn, Epic, Person, ProjectSummary, Sprint, TaskRef } from "@/lib/types";
import { SprintControl } from "./SprintControl";
import { SprintPrepPanel } from "./SprintPrepPanel";
import { getSprintPrep, type PrepTask } from "@/lib/actions/sprintPrep";
import { setTaskSprint } from "@/lib/actions/projectExtras";
import { createCard, moveCard } from "./actions";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";

type DropTarget = { columnKey: string; index: number };

/**
 * Brädet för ett projekt: kanban med dra-och-släpp, eller en tabell. Samma sökning och filter i båda.
 * Flyttar visas direkt och sparas i bakgrunden. Går det fel hoppar kortet tillbaka.
 */
export function KanbanBoard({
  columns,
  cards: serverCards,
  projectId,
  projects,
  people,
  epics: serverEpics,
  activeSprint,
  plannedSprint = null,
  sprintCount,
  canManageSprint,
  workMode = "sprint",
  meId,
  todayISO,
  initialOpen = null,
}: {
  columns: BoardColumn[];
  cards: BoardCard[];
  projectId: string;
  projects: Pick<ProjectSummary, "id" | "name" | "code">[];
  people: Person[];
  epics: Epic[];
  activeSprint: Sprint | null;
  plannedSprint?: Sprint | null;
  sprintCount: number;
  canManageSprint: boolean;
  /** Löpande arbete = inga sprintar */
  workMode?: "sprint" | "continuous";
  meId: string | null;
  todayISO: string;
  /** Ärende att öppna direkt (från en notis) */
  initialOpen?: (TaskRef & { project_id: string | null }) | null;
}) {
  const { cards, setCards, epics, patch, addEpic, error, setError, setOpenId, panel } = useTaskCards(serverCards, serverEpics, people, initialOpen);
  const [query, setQuery] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [epicFilter, setEpicFilter] = useState("");
  // Valda personer. Tom = alla. "none" = ej tilldelade.
  const [personFilter, setPersonFilter] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();
  const [view, setView] = useState<"board" | "table">("board");
  const [prepOpen, setPrepOpen] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; card: BoardCard } | null>(null);

  // Kom ihåg vald vy (läses efter första rendern så att servern och webbläsaren visar samma sak)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (localStorage.getItem("braden-vy") === "table") setView("table");
  }, []);
  const chooseView = (v: "board" | "table") => {
    setView(v);
    localStorage.setItem("braden-vy", v);
  };
  const sprintMode = workMode === "sprint";
  // Sprinten som ärenden importeras till: pågående, annars den förberedda
  const importTarget = sprintMode ? (activeSprint ?? plannedSprint) : null;
  // Riktigt kolumn-id → kolumn i vyn
  const keyOf = new Map(columns.flatMap((c) => Object.values(c.byProject).map((id) => [id, c.key] as const)));

  const inColumn = (columnKey: string, list = cards) =>
    list
      .filter((c) => keyOf.get(c.board_column_id) === columnKey)
      .sort((a, b) => a.sort_order - b.sort_order || (a.key ?? "").localeCompare(b.key ?? ""));

  const visible = (c: BoardCard) =>
    matchesSearch(c, query) &&
    (!epicFilter || c.epic_id === epicFilter) &&
    (personFilter.size === 0 || personFilter.has(c.assignee_id ?? "none"));

  // Det som visas (filtrerat)
  const shown = (columnKey: string) => inColumn(columnKey).filter(visible);

  // Tid för det som syns på brädet
  const shownCards = cards.filter(visible);
  const timeSpent = shownCards.reduce((sum, c) => sum + c.time_spent, 0);
  const estimate = shownCards.reduce((sum, c) => sum + (c.estimate_hours ?? 0), 0);

  // Personer som har ärenden på brädet (+ "Ej tilldelad" om det finns sådana)
  const assigned = new Set(cards.map((c) => c.assignee_id ?? "none"));

  const codeOf = new Map(projects.map((p) => [p.id, p.code]));
  const epicOptions = epics
    .filter((e) => !projectId || e.project_id === projectId)
    .map((e) => ({ value: e.id, label: e.name, hint: projectId ? null : codeOf.get(e.project_id) }));

  function drop() {
    const card = cards.find((c) => c.id === dragId);
    if (!card || !target) return reset();

    const column = columns.find((c) => c.key === target.columnKey)!;
    const realColumnId = column.byProject[card.project_id];
    if (!realColumnId) {
      setError(`Projektet har ingen kolumn som heter ”${column.name}”.`);
      return reset();
    }

    const current = inColumn(column.key);
    const oldIndex = current.findIndex((c) => c.id === card.id);
    // target.index gäller det som syns (kan vara filtrerat) – översätt till hela kolumnen
    const seen = shown(column.key);
    const anchor = seen[target.index];
    const last = seen[seen.length - 1];
    const wanted = anchor
      ? current.findIndex((c) => c.id === anchor.id)
      : last
        ? current.findIndex((c) => c.id === last.id) + 1
        : current.length;
    const index = oldIndex !== -1 && oldIndex < wanted ? wanted - 1 : wanted;
    const destination = current.filter((c) => c.id !== card.id);
    destination.splice(index, 0, {
      ...card,
      board_column_id: realColumnId,
      status: column.task_status ?? card.status,
    });

    // Ordningen sparas per riktig kolumn (kort från andra projekt rörs inte)
    const sameColumn = destination.filter((c) => c.board_column_id === realColumnId);
    const updated = new Map(sameColumn.map((c, i) => [c.id, { ...c, sort_order: i }]));

    const before = cards;
    setCards(cards.map((c) => updated.get(c.id) ?? c));
    setError(null);
    reset();

    startTransition(async () => {
      const res = await moveCard(card.id, realColumnId, sameColumn.map((c) => c.id));
      if (res.error) {
        setCards(before);
        setError(res.error);
      }
    });
  }

  function reset() {
    setDragId(null);
    setTarget(null);
  }

  async function sendToBacklog(card: BoardCard) {
    const res = await setTaskSprint(card.project_id, card.id, null);
    if (res.error) return setError(res.error);
    setError(null);
    setCards((prev) => prev.filter((c) => c.id !== card.id));
  }

  async function add(column: BoardColumn, { title, assignee_id, estimate_hours }: QuickTask): Promise<string | void> {    const realColumnId = column.byProject[projectId];
    const res = await createCard(realColumnId, title, { assignee_id, estimate_hours });
    if (res.error || !res.id) return res.error ?? "Kortet kunde inte sparas.";
    setError(null);
    const assignee = people.find((p) => p.id === assignee_id);
    setCards((prev) => [
      ...prev,
      {
        id: res.id!,
        key: res.key ?? null,
        title: title.trim(),
        project_id: projectId,
        board_column_id: realColumnId,
        sort_order: prev.filter((c) => c.board_column_id === realColumnId).length,
        list_order: null,
        status: column.task_status ?? "todo",
        source: "manual",
        estimate_hours,
        due_date: null,
        assignee_id,
        assignee_name: assignee ? (assignee.full_name ?? assignee.email) : null,
        epic_id: null,
        epic_name: null,
        assignee_seen_at: null,
        time_spent: 0,
        sprint_id: importTarget?.id ?? null,
        priority: "medium",
        ai_generated: false,
        subtasks: { total: 0, done: 0, hours: 0 },
        created_at: new Date().toISOString(),
        comment_count: 0,
      },
    ]);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {error && (
        <Notice tone="error">{error}</Notice>
      )}

      {/* Sprint och tid – egen grå rad över hela bredden */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-subtle px-4 py-2.5">
        <p className="text-sm text-ink-2" title="Registrerad tid och estimat för ärendena som syns på brädet">
          <span className="font-medium text-ink">{formatHours(timeSpent)}</span> registrerat
          {estimate > 0 && <span className="text-muted"> av {formatHours(estimate)} estimerat</span>}
        </p>
        <div className="ml-auto flex items-center gap-2">
          {sprintMode ? (
            <>
              {canManageSprint && (
                <button
                  type="button"
                  onClick={() => setPrepOpen(true)}
                  className="rounded-md border border-line bg-surface px-2.5 py-1 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
                >
                  Förbered sprint
                </button>
              )}
              <SprintControl
                projectId={projectId}
                sprint={activeSprint}
                plannedSprint={plannedSprint}
                sprintCount={sprintCount}
                canManage={canManageSprint}
                todayISO={todayISO}
              />
            </>
          ) : (
            <span className="text-sm text-muted">Löpande arbete – inga sprintar</span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <TaskSearch value={query} onChange={setQuery} />
        <FilterMenu
          label="Epic"
          icon={<Layers size={14} className="shrink-0" />}
          allLabel="Alla epics"
          searchPlaceholder="Sök epic…"
          value={epicFilter}
          options={epicOptions}
          onChange={setEpicFilter}
        />
        <div className="ml-2">
          <PersonFilter people={people} assigned={assigned} value={personFilter} onChange={setPersonFilter} />
        </div>
        <div role="group" aria-label="Vy" className="ml-auto inline-flex rounded-md border border-line bg-surface p-0.5">
          <ViewButton active={view === "board"} label="Kanban" onClick={() => chooseView("board")}>
            <Columns3 size={15} />
          </ViewButton>
          <ViewButton active={view === "table"} label="Tabell" onClick={() => chooseView("table")}>
            <Table2 size={15} />
          </ViewButton>
        </div>
      </div>

      {view === "table" && (
        <BoardTable
          cards={shownCards}
          columns={columns}
          keyOf={keyOf}
          onOpen={(id) => setOpenId(id)}
          onContext={(e, card) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, card });
          }}
        />
      )}

      {view === "board" && <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {columns.map((column) => {
          const list = shown(column.key);
          const isTarget = target?.columnKey === column.key;
          return (
            <section
              key={column.key}
              aria-label={column.name}
              className="flex w-72 shrink-0 flex-col rounded-xl bg-subtle"
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                // Över tom yta i kolumnen = lägg sist
                if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.dropzone) {
                  setTarget({ columnKey: column.key, index: list.length });
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop();
              }}
            >
              <header className="flex items-center gap-2 px-3 pb-2 pt-3">
                <StatusDot status={column.task_status} />
                <h2 className="text-sm font-medium">{column.name}</h2>
                <span className="text-xs text-muted">{list.length}</span>
              </header>

              <ol data-dropzone="true" className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                {list.map((card, i) => (
                  <li
                    key={card.id}
                    onDragOver={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const after = e.clientY > rect.top + rect.height / 2;
                      setTarget({ columnKey: column.key, index: after ? i + 1 : i });
                    }}
                  >
                    {isTarget && target.index === i && <DropLine />}
                    <Card
                      card={card}
                      epic={epics.find((e) => e.id === card.epic_id) ?? null}
                      people={people}
                      dragging={dragId === card.id}
                      onOpen={() => setOpenId(card.id)}
                      onContext={(e) => {
                        e.preventDefault();
                        setMenu({ x: e.clientX, y: e.clientY, card });
                      }}
                      onAssign={(assignee_id) => patch(card.id, { assignee_id })}
                      onDragStart={() => setDragId(card.id)}
                      onDragEnd={reset}
                    />
                  </li>
                ))}
                {isTarget && target.index === list.length && <DropLine />}
                {list.length === 0 && !target && (
                  <li
                    data-dropzone="true"
                    className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-muted"
                  >
                    Inga ärenden
                  </li>
                )}
              </ol>

              {column.task_status === "todo" && importTarget && (
                <ImportTask
                  projectId={projectId}
                  sprint={importTarget}
                  onImported={(task) => {
                    // Kortet kommer in från servern när sidan uppdateras; visa det direkt också
                    const realColumnId = column.byProject[projectId];
                    const assignee = people.find((p) => p.id === task.assignee_id);
                    setCards((prev) =>
                      prev.some((c) => c.id === task.id)
                        ? prev
                        : [
                            ...prev,
                            {
                              id: task.id,
                              key: task.key,
                              title: task.title,
                              project_id: projectId,
                              board_column_id: realColumnId,
                              sort_order: prev.filter((c) => c.board_column_id === realColumnId).length,
                              list_order: null,
                              status: "todo",
                              source: "manual",
                              estimate_hours: task.hours || null,
                              due_date: null,
                              assignee_id: task.assignee_id,
                              assignee_name: assignee ? (assignee.full_name ?? assignee.email) : null,
                              epic_id: task.epic_id,
                              epic_name: task.epic_name,
                              assignee_seen_at: null,
                              time_spent: 0,
                              sprint_id: importTarget.id,
                              priority: "medium",
                              ai_generated: false,
                              subtasks: { total: 0, done: 0, hours: 0 },
                            },
                          ],
                    );
                  }}
                  onError={setError}
                />
              )}
              <AddCard people={people} meId={meId} onAdd={(task) => add(column, task)} />
            </section>
          );
        })}
      </div>}

      {menu && (
        <CardMenu
          x={menu.x}
          y={menu.y}
          canBacklog={sprintMode && menu.card.sprint_id != null}
          onClose={() => setMenu(null)}
          onOpen={() => setOpenId(menu.card.id)}
          onBacklog={() => sendToBacklog(menu.card)}
        />
      )}

      {prepOpen && (
        <SprintPrepPanel
          projectId={projectId}
          people={people}
          activeSprint={activeSprint}
          plannedSprint={plannedSprint}
          boardCards={cards}
          sprintCount={sprintCount}
          onClose={() => setPrepOpen(false)}
        />
      )}

      {panel && (
        <TaskPanel
          {...panel}
          people={people}
          epics={epics}
          meId={meId}
          onCreateEpic={(name, color) => addEpic(panel.card.project_id, name, color)}
        />
      )}
    </div>
  );
}

function Card({
  card,
  epic,
  people,
  dragging,
  onOpen,
  onContext,
  onAssign,
  onDragStart,
  onDragEnd,
}: {
  card: BoardCard;
  epic: Epic | null;
  people: Person[];
  dragging: boolean;
  onOpen: () => void;
  onContext: (e: React.MouseEvent) => void;
  onAssign: (personId: string | null) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const tz = useTimeZone();
  const done = card.status === "done";
  const due = card.due_date
    ? new Date(card.due_date + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" })
    : null;
  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`${card.key ? card.key + " " : ""}${card.title}. Öppna`}
      onClick={onOpen}
      onContextMenu={onContext}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", card.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`cursor-grab rounded-lg border border-line bg-surface px-3 py-2.5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-opacity hover:border-line-strong active:cursor-grabbing ${
        dragging ? "opacity-40" : ""
      }`}
    >
      <p className={`text-sm leading-snug ${done ? "text-muted line-through" : ""}`}>
        {card.priority !== "medium" && card.priority !== "low" && (
          <span className="mr-1.5 inline-block align-[-2px]">
            <PriorityIcon priority={card.priority} size={13} />
          </span>
        )}
        {card.title}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
          {card.key && (
            <span className="rounded bg-leaf-100 px-1.5 py-0.5 font-medium text-leaf-900">{card.key}</span>
          )}
          {card.ai_generated && <AiBadge />}
          {epic && <EpicChip name={epic.name} color={epic.color} />}
          {card.estimate_hours != null && <span>{card.estimate_hours} h</span>}
          {card.subtasks.total > 0 && (
            <span
              className="inline-flex items-center gap-1"
              title={`${card.subtasks.done} av ${card.subtasks.total} deluppgifter klara${card.subtasks.hours ? ` · ${formatHours(card.subtasks.hours)} estimerat` : ""}`}
            >
              <ListTree size={12} />
              {card.subtasks.done}/{card.subtasks.total}
              {card.subtasks.hours > 0 && <span>· {formatHours(card.subtasks.hours)}</span>}
            </span>
          )}
          {due && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} />
              {due}
            </span>
          )}
          <span className="ml-auto flex items-center gap-1.5">
            {card.assignee_id && card.assignee_seen_at && (
              <SeenIcon label={`Sedd av ${card.assignee_name ?? "tilldelad"} · ${formatSeen(card.assignee_seen_at, tz)}`} />
            )}
            <AssigneeMenu people={people} value={card.assignee_id} onChange={onAssign} />
          </span>
      </div>
    </article>
  );
}

function AddCard({ people, meId, onAdd }: { people: Person[]; meId: string | null; onAdd: (task: QuickTask) => Promise<string | void> }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-2 mb-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink"
      >
        <Plus size={14} />
        Lägg till ärende
      </button>
    );
  }

  return (
    <div className="mx-2 mb-2">
      <QuickCreate compact autoFocus people={people} meId={meId} onCreate={onAdd} onCancel={() => setOpen(false)} />
    </div>
  );
}

function StatusDot({ status }: { status: BoardColumn["task_status"] }) {
  const tone =
    status === "done" ? "bg-leaf-700" : status === "in_progress" ? "bg-sun-700" : "border border-line-strong bg-surface";
  return <span className={`size-2 rounded-full ${tone}`} aria-hidden />;
}

function DropLine() {
  return <div className="my-0.5 h-0.5 rounded-full bg-primary" aria-hidden />;
}

function ViewButton({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid size-7 place-items-center rounded ${active ? "bg-subtle text-ink" : "text-muted hover:text-ink"}`}
    >
      {children}
    </button>
  );
}

const shortDate = (iso: string, tz: string) => formatInTz(iso, tz, { day: "numeric", month: "short", year: "numeric" });

/** Brädet som tabell: ett ärende per rad. */
function BoardTable({
  cards,
  columns,
  keyOf,
  onOpen,
  onContext,
}: {
  cards: BoardCard[];
  columns: BoardColumn[];
  keyOf: Map<string, string>;
  onOpen: (id: string) => void;
  onContext: (e: React.MouseEvent, card: BoardCard) => void;
}) {
  const tz = useTimeZone();
  const order = new Map(columns.map((c, i) => [c.key, i]));
  const rows = [...cards].sort(
    (a, b) =>
      (order.get(keyOf.get(a.board_column_id) ?? "") ?? 0) - (order.get(keyOf.get(b.board_column_id) ?? "") ?? 0) ||
      a.sort_order - b.sort_order,
  );
  const th = "px-3 py-2 text-left text-xs font-medium text-muted";
  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-line bg-surface">
      <table className="w-full min-w-[820px] border-collapse text-sm">
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-line">
            <th className={th}>Ärende</th>
            <th className={`${th} w-20`}>Kommentarer</th>
            <th className={`${th} w-44`}>Tilldelad</th>
            <th className={`${th} w-32`}>Skapad</th>
            <th className={`${th} w-24`}>Prio</th>
            <th className={`${th} w-32`}>Status</th>
            <th className={`${th} w-24 text-right`}>Estimat</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="px-3 py-10 text-center text-muted">
                Inga ärenden.
              </td>
            </tr>
          )}
          {rows.map((c) => {
            const column = columns.find((col) => col.key === keyOf.get(c.board_column_id));
            return (
              <tr
                key={c.id}
                tabIndex={0}
                onClick={() => onOpen(c.id)}
                onContextMenu={(e) => onContext(e, c)}
                onKeyDown={(e) => e.key === "Enter" && onOpen(c.id)}
                className="cursor-pointer border-b border-line last:border-0 hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none"
              >
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    {c.key && <span className="shrink-0 rounded bg-leaf-100 px-1.5 py-0.5 text-[11px] font-medium text-leaf-900">{c.key}</span>}
                    <span className={`truncate ${c.status === "done" ? "text-muted line-through" : ""}`}>{c.title}</span>
                    {c.ai_generated && <AiBadge />}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-muted">
                  {(c.comment_count ?? 0) > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare size={13} aria-hidden />
                      {c.comment_count}
                      <span className="sr-only"> kommentarer</span>
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <Avatar name={c.assignee_name} />
                    <span className={`truncate ${c.assignee_name ? "" : "text-muted"}`}>{c.assignee_name ?? "Ej tilldelad"}</span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-muted">{c.created_at ? shortDate(c.created_at, tz) : ""}</td>
                <td className="px-3 py-2.5">
                  <span className="inline-flex items-center gap-1.5 text-ink-2">
                    <PriorityIcon priority={c.priority} size={13} />
                    {PRIORITY_LABEL[c.priority]}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className="inline-flex items-center gap-1.5">
                    <StatusDot status={column?.task_status ?? c.status} />
                    {column?.name ?? ""}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ink-2">{c.estimate_hours != null ? formatHours(c.estimate_hours) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Högerklicksmeny för ett ärende. */
function CardMenu({
  x,
  y,
  canBacklog,
  onClose,
  onOpen,
  onBacklog,
}: {
  x: number;
  y: number;
  canBacklog: boolean;
  onClose: () => void;
  onOpen: () => void;
  onBacklog: () => void;
}) {
  const root = useRef<HTMLUListElement>(null);
  useClickOutside(root, true, onClose);
  const item = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle";
  return (
    <ul
      ref={root}
      role="menu"
      style={{ left: Math.min(x, window.innerWidth - 220), top: Math.min(y, window.innerHeight - 100) }}
      className="fixed z-50 w-52 rounded-lg border border-line bg-surface p-1 shadow-lg"
    >
      <li role="none">
        <button type="button" role="menuitem" className={item} onClick={() => (onClose(), onOpen())}>
          <ExternalLink size={14} className="text-muted" /> Öppna
        </button>
      </li>
      {canBacklog && (
        <li role="none">
          <button type="button" role="menuitem" className={item} onClick={() => (onClose(), onBacklog())}>
            <Undo2 size={14} className="text-muted" /> Skicka till backlog
          </button>
        </li>
      )}
    </ul>
  );
}

/** "Importera ärende" i Att göra: lägg ett ärende från projektets backlog på brädet. */
function ImportTask({
  projectId,
  sprint,
  onImported,
  onError,
}: {
  projectId: string;
  sprint: Sprint;
  onImported: (task: PrepTask) => void;
  onError: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<PrepTask[] | null>(null);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));

  async function show() {
    setOpen(true);
    setQuery("");
    setList((await getSprintPrep(projectId)).backlog.filter((t) => !t.sprint_id));
  }

  async function pick(task: PrepTask) {
    setOpen(false);
    const res = await setTaskSprint(projectId, task.id, sprint.id);
    if (res.error) return onError(res.error);
    onImported(task);
  }

  return (
    <div ref={root} className="relative mx-2">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : show())}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink"
      >
        <Download size={14} />
        Importera ärende
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-1 w-72 rounded-lg border border-line bg-surface shadow-lg">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sök i backloggen…"
            aria-label="Sök i backloggen"
            className="w-full rounded-t-lg border-b border-line bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted"
          />
          <ul className="max-h-60 overflow-y-auto p-1">
            {!list && <li className="px-2 py-1.5 text-sm text-muted">Hämtar…</li>}
            {list && matchesNone(list, query) && <li className="px-2 py-1.5 text-sm text-muted">{list.length ? "Inga träffar" : "Backloggen är tom"}</li>}
            {list
              ?.filter((t) => matchesSearch(t, query))
              .map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => pick(t)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle">
                    {t.key && <span className="shrink-0 text-xs text-muted">{t.key}</span>}
                    <span className="min-w-0 flex-1 truncate">{t.title}</span>
                    {t.hours > 0 && <span className="shrink-0 text-xs text-muted">{formatHours(t.hours)}</span>}
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const matchesNone = (list: PrepTask[], q: string) => !list.some((t) => matchesSearch(t, q));
