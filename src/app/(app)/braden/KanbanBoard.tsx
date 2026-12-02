"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, FolderKanban, Layers, Plus } from "lucide-react";
import { Avatar, AssigneeMenu } from "@/components/AssigneeMenu";
import { FilterMenu } from "@/components/FilterMenu";
import { EpicChip } from "@/components/EpicMenu";
import { SeenIcon, formatSeen } from "@/components/Seen";
import { TaskPanel } from "@/components/TaskPanel";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import { formatHours } from "@/lib/format";
import type { BoardCard, BoardColumn, Epic, Person, ProjectSummary, Sprint } from "@/lib/types";
import { SprintControl } from "./SprintControl";
import { createCard, moveCard } from "./actions";

type DropTarget = { columnKey: string; index: number };

/**
 * Kanban-tavla med dra-och-släpp – för ett projekt eller alla projekt.
 * I "alla projekt" är kolumnerna ihopslagna per namn; ett kort flyttas
 * till motsvarande kolumn i sitt eget projekt.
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
  sprintCount,
  canManageSprint,
}: {
  columns: BoardColumn[];
  cards: BoardCard[];
  projectId: string | null;
  projects: Pick<ProjectSummary, "id" | "name" | "code">[];
  people: Person[];
  epics: Epic[];
  activeSprint: Sprint | null;
  sprintCount: number;
  canManageSprint: boolean;
}) {
  const { cards, setCards, epics, patch, move, addEpic, error, setError } = useTaskCards(serverCards, serverEpics, people);
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [epicFilter, setEpicFilter] = useState("");
  // Valda personer. Tom = alla. "none" = ej tilldelade.
  const [personFilter, setPersonFilter] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();
  const [switching, startSwitch] = useTransition();
  const router = useRouter();
  const openCard = cards.find((c) => c.id === openId) ?? null;

  // Riktigt kolumn-id → kolumn i vyn
  const keyOf = new Map(columns.flatMap((c) => Object.values(c.byProject).map((id) => [id, c.key] as const)));

  const inColumn = (columnKey: string, list = cards) =>
    list
      .filter((c) => keyOf.get(c.board_column_id) === columnKey)
      .sort((a, b) => a.sort_order - b.sort_order || (a.key ?? "").localeCompare(b.key ?? ""));

  const visible = (c: BoardCard) =>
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
  const boardPeople = people.filter((p) => assigned.has(p.id));
  const togglePerson = (id: string) =>
    setPersonFilter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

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

  async function add(column: BoardColumn, title: string) {
    if (!projectId) return;
    const realColumnId = column.byProject[projectId];
    const res = await createCard(realColumnId, title);
    if (res.error || !res.id) {
      setError(res.error ?? "Kortet kunde inte sparas.");
      return;
    }
    setError(null);
    setCards((prev) => [
      ...prev,
      {
        id: res.id!,
        key: res.key ?? null,
        title: title.trim(),
        project_id: projectId,
        board_column_id: realColumnId,
        sort_order: prev.filter((c) => c.board_column_id === realColumnId).length,
        status: column.task_status ?? "todo",
        source: "manual",
        estimate_hours: null,
        due_date: null,
        assignee_id: null,
        assignee_name: null,
        epic_id: null,
        epic_name: null,
        assignee_seen_at: null,
        time_spent: 0,
        sprint_id: null,
      },
    ]);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {error && (
        <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm text-ink">
          {error}
        </p>
      )}

      <div className={`flex flex-wrap items-center gap-2 ${switching ? "opacity-60" : ""}`}>
        <FilterMenu
          label="Projekt"
          icon={<FolderKanban size={14} className="shrink-0" />}
          allLabel="Alla projekt"
          searchPlaceholder="Sök projekt…"
          value={projectId ?? ""}
          options={projects.map((p) => ({ value: p.id, label: p.name, hint: p.code }))}
          onChange={(id) => startSwitch(() => router.push(id ? `/braden?projekt=${id}` : "/braden"))}
        />
        <FilterMenu
          label="Epic"
          icon={<Layers size={14} className="shrink-0" />}
          allLabel="Alla epics"
          searchPlaceholder="Sök epic…"
          value={epicFilter}
          options={epicOptions}
          onChange={setEpicFilter}
        />

        {(boardPeople.length > 0 || assigned.has("none")) && (
          <div role="group" aria-label="Filtrera på person" className="ml-2 flex items-center gap-1">
            {boardPeople.map((p) => (
              <PersonToggle
                key={p.id}
                name={p.full_name ?? p.email}
                src={p.avatar_url}
                on={personFilter.has(p.id)}
                dimmed={personFilter.size > 0 && !personFilter.has(p.id)}
                onClick={() => togglePerson(p.id)}
              />
            ))}
            {assigned.has("none") && (
              <PersonToggle
                name={null}
                on={personFilter.has("none")}
                dimmed={personFilter.size > 0 && !personFilter.has("none")}
                onClick={() => togglePerson("none")}
              />
            )}
            {personFilter.size > 0 && (
              <button type="button" onClick={() => setPersonFilter(new Set())} className="ml-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink">
                Visa alla
              </button>
            )}
          </div>
        )}

        <div className="ml-auto flex items-center gap-4">
          <p className="text-sm text-ink-2" title="Registrerad tid och estimat för ärendena som syns på brädet">
            <span className="font-medium text-ink">{formatHours(timeSpent)}</span> lagt
            {estimate > 0 && <span className="text-muted"> av {formatHours(estimate)} estimerat</span>}
          </p>
          {projectId && (
            <SprintControl
              projectId={projectId}
              sprint={activeSprint}
              sprintCount={sprintCount}
              openCount={cards.filter((c) => c.status !== "done").length}
              doneCount={cards.filter((c) => c.status === "done").length}
              canManage={canManageSprint}
            />
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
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
                    Inga kort
                  </li>
                )}
              </ol>

              {projectId && <AddCard onAdd={(title) => add(column, title)} />}
            </section>
          );
        })}
      </div>
      {!projectId && <p className="text-xs text-muted">Välj ett projekt ovan för att lägga till kort.</p>}

      {openCard && (
        <TaskPanel
          card={openCard}
          people={people}
          epics={epics}
          onCreateEpic={(name, color) => addEpic(openCard.project_id, name, color)}
          onPatch={(change) => patch(openCard.id, change)}
          onMove={(column) => move(openCard.id, column)}
          onClose={() => setOpenId(null)}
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
  onAssign,
  onDragStart,
  onDragEnd,
}: {
  card: BoardCard;
  epic: Epic | null;
  people: Person[];
  dragging: boolean;
  onOpen: () => void;
  onAssign: (personId: string | null) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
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
      <p className={`text-sm leading-snug ${done ? "text-muted line-through" : ""}`}>{card.title}</p>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
          {card.key && (
            <span className="rounded bg-leaf-100 px-1.5 py-0.5 font-medium text-leaf-900">{card.key}</span>
          )}
          {epic && <EpicChip name={epic.name} color={epic.color} />}
          {card.estimate_hours != null && <span>{card.estimate_hours} h</span>}
          {due && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} />
              {due}
            </span>
          )}
          <span className="ml-auto flex items-center gap-1.5">
            {card.assignee_id && card.assignee_seen_at && (
              <SeenIcon label={`Sedd av ${card.assignee_name ?? "tilldelad"} · ${formatSeen(card.assignee_seen_at)}`} />
            )}
            <AssigneeMenu people={people} value={card.assignee_id} onChange={onAssign} />
          </span>
      </div>
    </article>
  );
}

/** Profilbild som slår på/av filtret för en person. */
function PersonToggle({
  name,
  src,
  on,
  dimmed,
  onClick,
}: {
  name: string | null;
  src?: string | null;
  on: boolean;
  dimmed: boolean;
  onClick: () => void;
}) {
  const label = name ?? "Ej tilldelad";
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`rounded-full p-0.5 ring-2 transition-opacity ${on ? "ring-primary" : "ring-transparent hover:ring-line-strong"} ${
        dimmed ? "opacity-35 hover:opacity-70" : ""
      }`}
    >
      <Avatar name={name} src={src} size="md" />
    </button>
  );
}

function AddCard({ onAdd }: { onAdd: (title: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-2 mb-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink"
      >
        <Plus size={14} />
        Lägg till kort
      </button>
    );
  }

  return (
    <form
      className="mx-2 mb-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const title = input.current?.value ?? "";
        if (!title.trim()) return setOpen(false);
        setSaving(true);
        await onAdd(title);
        setSaving(false);
        if (input.current) input.current.value = "";
        input.current?.focus();
      }}
    >
      <input
        ref={input}
        autoFocus
        disabled={saving}
        placeholder="Vad ska göras?"
        aria-label="Titel på nytt kort"
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        onBlur={(e) => !e.currentTarget.value && setOpen(false)}
        className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
      />
      <p className="mt-1 px-1 text-[11px] text-muted">Enter sparar · Esc avbryter</p>
    </form>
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

