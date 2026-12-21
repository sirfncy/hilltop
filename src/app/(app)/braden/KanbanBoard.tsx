"use client";

import { Segmented } from "@/components/Segmented";
import { useEffect, useRef, useState, useTransition } from "react";
import { CalendarDays, Columns3, Download, ExternalLink, Flag, Layers, LifeBuoy, ListTree, Plus, Table2, Undo2 } from "lucide-react";
import { AssigneeMenu } from "@/components/AssigneeMenu";
import { PersonFilter, TaskSearch, matchesSearch } from "@/components/PersonFilter";
import { FilterMenu } from "@/components/FilterMenu";
import { EpicChip } from "@/components/EpicMenu";
import { SeenIcon, formatSeen } from "@/components/Seen";
import { TaskPanel } from "@/components/LazyPanels";
import { TaskColumnsHeader, TaskList, TaskRow, type TaskEditing } from "@/components/TaskTable";
import { QuickCreate, type QuickTask } from "@/components/QuickCreate";
import { AiBadge, AiEstimateMark, PRIORITY_LABEL, PriorityIcon, useClickOutside } from "@/components/TaskBits";
import { SlaBadge } from "@/components/SupportBits";
import { useLiveTasks } from "@/lib/hooks/useLiveTasks";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import { formatHours } from "@/lib/format";
import type { BoardCard, BoardColumn, Epic, Person, ProjectSummary, Priority, Sprint, TaskRef } from "@/lib/types";
import { SprintControl } from "./SprintControl";
import { getSprintPrep, type PrepTask } from "@/lib/actions/sprintPrep";
import { setTaskBacklog, setTaskSprint } from "@/lib/actions/projectExtras";
import { createCard, moveCard } from "./actions";
import { showUndo } from "@/lib/undo";
import { useTaskSelection } from "@/lib/hooks/useTaskSelection";
import { Notice } from "@/components/Notice";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import { useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";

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
  canLogTime = true,
  workMode = "sprint",
  meId,
  todayISO,
  locale,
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
  /** Kunder kan se nedlagd tid men inte registrera själva */
  canLogTime?: boolean;
  /** Löpande arbete = inga sprintar */
  workMode?: "sprint" | "continuous";
  meId: string | null;
  todayISO: string;
  locale: Locale;
  /** Ärende att öppna direkt (från en notis) */
  initialOpen?: (TaskRef & { project_id: string | null }) | null;
}) {
  const { cards, setCards, epics, patch, move, addEpic, error, setError, setOpenId, panel } = useTaskCards(serverCards, serverEpics, people, initialOpen);
  const [query, setQuery] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  // dragover skickas hela tiden medan man drar – rita bara om när målet faktiskt flyttar sig
  const moveTarget = (columnKey: DropTarget["columnKey"], index: number) =>
    setTarget((prev) => (prev && prev.columnKey === columnKey && prev.index === index ? prev : { columnKey, index }));
  const [epicFilter, setEpicFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  // Valda personer. Tom = alla. "none" = ej tilldelade.
  const [personFilter, setPersonFilter] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();
  const [view, setView] = useState<"board" | "table">("board");
  const [menu, setMenu] = useState<{ x: number; y: number; card: BoardCard } | null>(null);
  // Ändringar som andra gör syns direkt (pausas medan du drar ett kort)
  useLiveTasks(projectId ?? null, dragId != null);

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
  // Sprintprojekt utan startad sprint: brädet är tomt och nya ärenden skapas i backloggen, inte här
  const noSprint = sprintMode && !activeSprint;
  // Riktigt kolumn-id → kolumn i vyn
  const keyOf = new Map(columns.flatMap((c) => Object.values(c.byProject).map((id) => [id, c.key] as const)));

  const inColumn = (columnKey: string, list = cards) =>
    list
      .filter((c) => keyOf.get(c.board_column_id) === columnKey)
      .sort((a, b) => a.sort_order - b.sort_order || (a.key ?? "").localeCompare(b.key ?? ""));

  const visible = (c: BoardCard) =>
    matchesSearch(c, query) &&
    (!epicFilter || c.epic_id === epicFilter) &&
    (!priorityFilter || c.priority === priorityFilter) &&
    (personFilter.size === 0 || personFilter.has(c.assignee_id ?? "none"));

  // Det som visas (filtrerat)
  const shown = (columnKey: string) => inColumn(columnKey).filter(visible);

  // Tid för det som syns på brädet
  const shownCards = cards.filter(visible);
  // Deluppgifternas estimat och registrerade tid räknas alltid med
  const spentOf = (c: BoardCard) => c.time_spent + (c.subtasks.spent ?? 0);
  const estimateOf = (c: BoardCard) => (c.estimate_hours ?? 0) + c.subtasks.hours;
  /** Timmar kvar för korten: estimat minus registrerad tid (aldrig under noll per kort) */
  const hoursLeft = (list: BoardCard[]) => list.reduce((sum, c) => sum + Math.max(0, estimateOf(c) - spentOf(c)), 0);

  // Personer som har ärenden på brädet
  const assigned = new Set(cards.map((c) => c.assignee_id ?? "none"));

  const codeOf = new Map(projects.map((p) => [p.id, p.code]));
  const epicOptions = epics
    .filter((e) => !projectId || e.project_id === projectId)
    .map((e) => ({ value: e.id, label: e.name, hint: projectId ? null : codeOf.get(e.project_id) }));
  const priorityOptions = (["high", "medium", "low"] as Priority[]).map((p) => ({ value: p, label: t(locale, PRIORITY_LABEL[p]) }));

  function drop() {
    const card = cards.find((c) => c.id === dragId);
    if (!card || !target) return reset();
    dropAt(card, target);
  }

  /** Tangentbord: Alt + pil vänster/höger flyttar kortet sist i grannkolumnen. */
  function moveByKey(card: BoardCard, step: -1 | 1) {
    const from = columns.findIndex((c) => c.key === keyOf.get(card.board_column_id));
    const to = columns[from + step];
    if (from === -1 || !to) return;
    dropAt(card, { columnKey: to.key, index: shown(to.key).length });
    // Behåll fokus på kortet i den nya kolumnen
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-card-id="${card.id}"]`)?.focus());
  }

  function dropAt(card: BoardCard, target: DropTarget) {

    const column = columns.find((c) => c.key === target.columnKey)!;
    const realColumnId = column.byProject[card.project_id];
    if (!realColumnId) {
      setError(t(locale, "Projektet har ingen kolumn som heter ”{name}”.", { name: column.name }));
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

    // Bara korten den här flytten rör återställs om den misslyckas
    const before = new Map(cards.filter((c) => updated.has(c.id)).map((c) => [c.id, c]));
    setCards(cards.map((c) => updated.get(c.id) ?? c));
    setError(null);
    reset();

    startTransition(async () => {
      const res = await moveCard(card.id, realColumnId, sameColumn.map((c) => c.id));
      if (res.error) {
        if (!res.moved) setCards((cur) => cur.map((c) => before.get(c.id) ?? c));
        setError(res.error);
      } else if (card.board_column_id && card.board_column_id !== realColumnId) {
        // Ångra = kortet tillbaka på sin gamla plats i kolumnen det kom från
        const oldColumnId = card.board_column_id;
        const oldOrder = cards.filter((c) => c.board_column_id === oldColumnId).sort((a, b) => a.sort_order - b.sort_order).map((c) => c.id);
        showUndo(t(locale, "Flyttat till {name}", { name: t(locale, column.name) }), async () => {
          setCards((cur) => cur.map((c) => (c.id === card.id ? card : c)));
          const back = await moveCard(card.id, oldColumnId, oldOrder);
          if (back.error) setError(back.error);
        });
      }
    });
  }

  function reset() {
    setDragId(null);
    setTarget(null);
  }

  async function sendToBacklog(card: BoardCard) {
    const res = sprintMode ? await setTaskSprint(card.project_id, card.id, null) : await setTaskBacklog(card.project_id, card.id, true);
    if (res.error) return setError(res.error);
    setError(null);
    setCards((prev) => prev.filter((c) => c.id !== card.id));
  }

  async function add(column: BoardColumn, { title, assignee_id, estimate_hours }: QuickTask): Promise<string | void> {    const realColumnId = column.byProject[projectId];
    const res = await createCard(realColumnId, title, { assignee_id, estimate_hours });
    if (res.error || !res.id) return res.error ?? t(locale, "Kortet kunde inte sparas.");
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

  const todoColumn = columns.find((c) => c.task_status === "todo");

  function importedToBoard(column: BoardColumn, sprint: Sprint | null, task: PrepTask) {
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
              sprint_id: sprint?.id ?? null,
              priority: "medium",
              ai_generated: false,
              subtasks: { total: 0, done: 0, hours: 0 },
            },
          ],
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {error && (
        <Notice tone="error">{error}</Notice>
      )}

      {/* Sprinten – egen grå rad över hela bredden: namn och slutdatum till vänster, knappar till höger */}
      {sprintMode && (
        <div className="flex flex-col gap-2 rounded-lg bg-subtle px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4">
          <p className="flex min-w-0 items-center gap-2 text-sm">
            {activeSprint ? (
              <>
                <Flag size={14} aria-hidden className="shrink-0 text-primary" />
                <span className="truncate font-medium text-ink">{activeSprint.name}</span>
                {activeSprint.ends_on && (
                  <span className="shrink-0 whitespace-nowrap text-muted">
                    · {t(locale, "slutar {date}", { date: new Date(activeSprint.ends_on + "T00:00").toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" }) })}
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted">{t(locale, "Ingen pågående sprint")}</span>
            )}
          </p>
          <div className="flex min-w-0 items-center gap-2 sm:ml-auto sm:justify-end">
            <SprintControl
              projectId={projectId}
              sprint={activeSprint}
              plannedSprint={plannedSprint}
              sprintCount={sprintCount}
              canManage={canManageSprint}
              todayISO={todayISO}
              people={people}
              locale={locale}
            />
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <TaskSearch value={query} onChange={setQuery} />
        <FilterMenu
          label={t(locale, "Epic")}
          icon={<Layers size={14} className="shrink-0" />}
          allLabel={t(locale, "Alla epics")}
          emptyLabel={t(locale, "Epic")}
          searchPlaceholder={t(locale, "Sök epic…")}
          value={epicFilter}
          options={epicOptions}
          onChange={setEpicFilter}
        />
        <FilterMenu
          label={t(locale, "Prioritet")}
          icon={<Flag size={14} className="shrink-0" />}
          allLabel={t(locale, "Alla prioriteter")}
          emptyLabel={t(locale, "Prio")}
          value={priorityFilter}
          options={priorityOptions}
          onChange={setPriorityFilter}
        />
        <div className="ml-2">
          <PersonFilter people={people} assigned={assigned} value={personFilter} onChange={setPersonFilter} />
        </div>
        <Segmented
          label={t(locale, "Vy")}
          size="sm"
          className="ml-auto"
          value={view}
          onChange={chooseView}
          options={[
            { value: "board", label: t(locale, "Kanban"), icon: <Columns3 size={15} />, iconOnly: true },
            { value: "table", label: t(locale, "Tabell"), icon: <Table2 size={15} />, iconOnly: true },
          ]}
        />
      </div>

      {noSprint && (
        <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-line px-6 py-8 text-center">
          <p className="font-medium">{t(locale, plannedSprint ? "Sprinten är inte startad" : "Ingen sprint än")}</p>
          <p className="max-w-md text-sm text-muted">
            {canManageSprint
              ? t(locale, "Brädet visar sprintens ärenden. Konfigurera en sprint och välj ärenden från backloggen.")
              : t(locale, "Brädet visar sprintens ärenden. Allt annat ligger i backloggen.")}
          </p>
        </div>
      )}

      {!noSprint && view === "table" && (
        <BoardTable
          cards={shownCards}
          columns={columns}
          keyOf={keyOf}
          editing={{ people, epics, patch, move, addEpic }}
          openId={panel?.card.id ?? null}
          onOpen={(id) => setOpenId(id)}
          onContext={(e, card) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, card });
          }}
          footer={
            todoColumn && !noSprint && (
              <div className="mt-2 flex flex-wrap items-start gap-1 [&>*]:mx-0 [&>*]:mb-0">
                <AddCard people={people} meId={meId} onAdd={(task) => add(todoColumn, task)} />
                {(importTarget || !sprintMode) && (
                  <ImportTask projectId={projectId} sprint={importTarget} onImported={(task) => importedToBoard(todoColumn, importTarget, task)} onError={setError} />
                )}
              </div>
            )
          }
        />
      )}

      {!noSprint && view === "board" && <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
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
                  moveTarget(column.key, list.length);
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
                {column.task_status !== "done" && hoursLeft(list) > 0 && (
                  <span className="ml-auto text-xs tabular-nums text-muted" title={t(locale, "Estimat minus registrerad tid")}>
                    {formatHours(hoursLeft(list))}
                  </span>
                )}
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
                      moveTarget(column.key, after ? i + 1 : i);
                    }}
                  >
                    {isTarget && target.index === i && <DropLine />}
                    <Card
                      card={card}
                      locale={locale}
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
                      onMoveBy={(step) => moveByKey(card, step)}
                    />
                  </li>
                ))}
                {isTarget && target.index === list.length && <DropLine />}
                {list.length === 0 && !target && (
                  <li
                    data-dropzone="true"
                    className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-muted"
                  >
                    {t(locale, "Inga ärenden")}
                  </li>
                )}
              </ol>

              {column.task_status === "todo" && (importTarget || !sprintMode) && (
                <ImportTask
                  projectId={projectId}
                  sprint={importTarget}
                  onImported={(task) => importedToBoard(column, importTarget, task)}
                  onError={setError}
                />
              )}
              {!noSprint && <AddCard people={people} meId={meId} onAdd={(task) => add(column, task)} />}
            </section>
          );
        })}
      </div>}

      {menu && (
        <CardMenu
          x={menu.x}
          y={menu.y}
          canBacklog={sprintMode ? menu.card.sprint_id != null : true}
          onClose={() => setMenu(null)}
          onOpen={() => setOpenId(menu.card.id)}
          onBacklog={() => sendToBacklog(menu.card)}
        />
      )}


      {panel && (
        <TaskPanel
          locale={locale}
          {...panel}
          people={people}
          epics={epics}
          meId={meId}
          canLogTime={canLogTime}
          supportEditable={canManageSprint}
          onCreateEpic={(name, color) => addEpic(panel.card.project_id, name, color)}
        />
      )}
    </div>
  );
}

function Card({
  card,
  locale,
  epic,
  people,
  dragging,
  onOpen,
  onContext,
  onAssign,
  onDragStart,
  onDragEnd,
  onMoveBy,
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
  /** Alt + pil: flytta till kolumnen till vänster (-1) eller höger (1) */
  onMoveBy: (step: -1 | 1) => void;
  locale: Locale;
}) {
  const tz = useTimeZone();
  const done = card.status === "done";
  const due = card.due_date
    ? new Date(card.due_date + "T00:00").toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" })
    : null;
  return (
    <article
      role="button"
      tabIndex={0}
      data-card-id={card.id}
      data-task-nav
      aria-label={`${card.key ? card.key + " " : ""}${card.title}. ${t(locale, "Öppna")}`}
      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
      title={t(locale, "Alt + pil vänster/höger flyttar kortet")}
      onClick={onOpen}
      onContextMenu={onContext}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return; // tangenter i menyn inne i kortet
        if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          onMoveBy(e.key === "ArrowLeft" ? -1 : 1);
          return;
        }
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      draggable
      data-drag-id={card.id}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", card.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`cursor-pointer rounded-lg border border-line bg-surface px-3 py-2.5 shadow-card transition-opacity hover:border-line-strong ${
        card.support ? "overflow-hidden pt-0" : ""
      } ${dragging ? "opacity-40" : ""}`}
    >
      {card.support && (
        // Supportkort: tonad rubrikrad överst, med tiden kvar till höger tills ärendet påbörjas
        <div className="-mx-3 mb-2 flex items-center gap-1.5 bg-primary-soft px-3 py-1.5 text-[11px] font-medium text-primary">
          <LifeBuoy size={12} aria-hidden />
          {t(locale, "Support")}
          {card.status !== "in_progress" && !done && !card.support.started_at && (
            <span className="ml-auto">
              <SlaBadge support={card.support} status={card.status} createdAt={card.created_at} />
            </span>
          )}
        </div>
      )}
      <p className={`text-[15px] leading-snug ${done ? "text-muted line-through" : ""}`}>
        {card.priority !== "medium" && card.priority !== "low" && (
          <span className="mr-1.5 inline-block align-[-2px]">
            <PriorityIcon priority={card.priority} size={13} />
          </span>
        )}
        {card.title}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
          {card.key && <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{card.key}</span>}
          {card.ai_generated && <AiBadge />}
          {epic && <EpicChip name={epic.name} color={epic.color} />}
          {card.estimate_hours != null && (
            <span className="inline-flex items-center gap-0.5">
              {card.estimate_hours} {t(locale, "h")}
              {card.estimate_by_ai && <AiEstimateMark />}
            </span>
          )}
          {card.subtasks.total > 0 && (
            <span
              className="inline-flex items-center gap-1"
              title={`${t(locale, "{done} av {total} deluppgifter klara", { done: card.subtasks.done, total: card.subtasks.total })}${card.subtasks.hours ? ` · ${t(locale, "{hours} estimerat", { hours: formatHours(card.subtasks.hours) })}` : ""}`}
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
              <SeenIcon label={`${t(locale, "Sedd av {names}", { names: card.assignee_name ?? t(locale, "tilldelad") })} · ${formatSeen(card.assignee_seen_at, tz, locale)}`} />
            )}
            <AssigneeMenu people={people} value={card.assignee_id} onChange={onAssign} size="md" />
          </span>
      </div>
    </article>
  );
}

function AddCard({ people, meId, onAdd }: { people: Person[]; meId: string | null; onAdd: (task: QuickTask) => Promise<string | void> }) {
  const tr = useT();
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-2 mb-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink"
      >
        <Plus size={14} />
        {tr("Lägg till nytt ärende")}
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

/** Luckan där kortet hamnar: korten runt om makar på sig (.drop-gap i globals.css). */
function DropLine() {
  return <div className="drop-gap" aria-hidden />;
}

/** Brädet som tabell: samma rader som i Mitt arbete och projektets ärenden. */
function BoardTable({
  cards,
  columns,
  keyOf,
  editing,
  openId,
  onOpen,
  onContext,
  footer,
}: {
  footer?: React.ReactNode;
  cards: BoardCard[];
  columns: BoardColumn[];
  keyOf: Map<string, string>;
  editing: TaskEditing;
  openId: string | null;
  onOpen: (id: string) => void;
  onContext: (e: React.MouseEvent, card: BoardCard) => void;
}) {
  const tr = useT();
  const order = new Map(columns.map((c, i) => [c.key, i]));
  const rows = [...cards].sort(
    (a, b) =>
      (order.get(keyOf.get(a.board_column_id) ?? "") ?? 0) - (order.get(keyOf.get(b.board_column_id) ?? "") ?? 0) ||
      a.sort_order - b.sort_order,
  );
  const { selected, select, bar } = useTaskSelection({ cards, visibleIds: rows.map((c) => c.id), people: editing.people, patch: editing.patch, move: editing.move });
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-2">
      {bar}
      {rows.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface px-5 py-10 text-center text-muted">{tr("Inga ärenden.")}</p>
      ) : (
        <TaskList>
          <li><TaskColumnsHeader /></li>
          {rows.map((c) => (
            <li key={c.id} className="last:rounded-b-xl">
              <TaskRow card={c} editing={editing} open={openId === c.id} onOpen={() => onOpen(c.id)} onContextMenu={(e) => onContext(e, c)} selected={selected.has(c.id)} onSelect={(range) => select(c.id, range)} />
            </li>
          ))}
        </TaskList>
      )}
      {footer}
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
  const tr = useT();
  const root = useRef<HTMLUListElement>(null);
  useClickOutside(root, true, onClose);
  // Öppnad med tangentbordet (menytangenten / Shift+F10): menyn hamnar vid kortet i stället för i hörnet
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const at = x === 0 && y === 0 && opener ? opener.getBoundingClientRect() : null;
  const left = at ? at.left + 8 : x;
  const top = at ? at.top + 8 : y;
  // Fokus på första valet; piltangenterna går mellan valen. När menyn stängs: tillbaka till kortet.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      requestAnimationFrame(() => {
        const now = document.activeElement;
        if (opener?.isConnected && (!now || now === document.body)) opener.focus({ preventScroll: true });
      });
    };
  }, [opener]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };
  const item = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle";
  return (
    <ul
      ref={root}
      role="menu"
      aria-label={tr("Åtgärder för ärendet")}
      onKeyDown={onKeyDown}
      style={{ left: Math.min(left, window.innerWidth - 220), top: Math.min(top, window.innerHeight - 100) }}
      className="fixed z-50 w-52 rounded-lg border border-line bg-surface p-1 shadow-lg"
    >
      <li role="none">
        <button type="button" role="menuitem" className={item} onClick={() => (onClose(), onOpen())}>
          <ExternalLink size={14} className="text-muted" /> {tr("Öppna")}
        </button>
      </li>
      {canBacklog && (
        <li role="none">
          <button type="button" role="menuitem" className={item} onClick={() => (onClose(), onBacklog())}>
            <Undo2 size={14} className="text-muted" /> {tr("Skicka till backlog")}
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
  /** null = löpande kund: hämta från backloggen till brädet */
  sprint: Sprint | null;
  onImported: (task: PrepTask) => void;
  onError: (message: string) => void;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<PrepTask[] | null>(null);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));

  async function show() {
    setOpen(true);
    setQuery("");
    // Går hämtningen inte igenom visas en tom lista i stället för evigt "Hämtar…"
    const prep = await getSprintPrep(projectId).catch(() => null);
    setList((prep?.backlog ?? []).filter((t) => (sprint ? !t.sprint_id : t.in_backlog)));
  }

  async function pick(task: PrepTask) {
    setOpen(false);
    const res = sprint ? await setTaskSprint(projectId, task.id, sprint.id) : await setTaskBacklog(projectId, task.id, false);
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
        {tr("Importera ärende")}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-1 w-72 rounded-lg border border-line bg-surface shadow-lg">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Sök i backloggen…")}
            aria-label={tr("Sök i backloggen")}
            className="w-full rounded-t-lg border-b border-line bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted"
          />
          <ul className="max-h-60 overflow-y-auto p-1">
            {!list && <li className="px-2 py-1.5 text-sm text-muted">{tr("Hämtar…")}</li>}
            {list && matchesNone(list, query) && <li className="px-2 py-1.5 text-sm text-muted">{list.length ? tr("Inga träffar") : tr("Backloggen är tom")}</li>}
            {list
              ?.filter((t) => matchesSearch(t, query))
              .map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => pick(t)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle">
                    {t.key && <span data-task-peek={t.key} className="shrink-0 text-xs text-muted">{t.key}</span>}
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
