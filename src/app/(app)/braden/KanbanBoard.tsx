"use client";

import { useRef, useState, useTransition } from "react";
import { CalendarDays, Plus } from "lucide-react";
import type { BoardCard, BoardColumn } from "@/lib/types";
import { createCard, moveCard } from "./actions";

type DropTarget = { columnId: string; index: number };

/**
 * Kanban-tavla med dra-och-släpp.
 * Flyttar visas direkt (optimistiskt) och sparas sedan i bakgrunden.
 * Går sparandet fel hoppar kortet tillbaka och ett meddelande visas.
 */
export function KanbanBoard({ columns, cards: serverCards }: { columns: BoardColumn[]; cards: BoardCard[] }) {
  const [cards, setCards] = useState(serverCards);
  const [prevServerCards, setPrevServerCards] = useState(serverCards);
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Ny data från servern (efter sparning) ersätter den lokala kopian.
  if (serverCards !== prevServerCards) {
    setPrevServerCards(serverCards);
    setCards(serverCards);
  }

  const inColumn = (columnId: string, list = cards) =>
    list.filter((c) => c.board_column_id === columnId).sort((a, b) => a.sort_order - b.sort_order);

  function drop() {
    if (!dragId || !target) return reset();
    const card = cards.find((c) => c.id === dragId);
    if (!card) return reset();

    const column = columns.find((c) => c.id === target.columnId)!;
    const destination = inColumn(target.columnId).filter((c) => c.id !== dragId);
    // Justera index om kortet flyttas nedåt i samma kolumn
    const oldIndex = inColumn(target.columnId).findIndex((c) => c.id === dragId);
    const index = oldIndex !== -1 && oldIndex < target.index ? target.index - 1 : target.index;
    destination.splice(index, 0, { ...card, board_column_id: column.id, status: column.task_status ?? card.status });

    const before = cards;
    const reordered = new Map(destination.map((c, i) => [c.id, { ...c, sort_order: i }]));
    const next = cards.map((c) => reordered.get(c.id) ?? c);
    setCards(next);
    setError(null);
    reset();

    startTransition(async () => {
      const res = await moveCard(card.id, column.id, destination.map((c) => c.id));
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

  async function add(columnId: string, title: string) {
    const column = columns.find((c) => c.id === columnId)!;
    const res = await createCard(columnId, title);
    if (res.error || !res.id) {
      setError(res.error ?? "Kortet kunde inte sparas.");
      return;
    }
    setError(null);
    setCards((prev) => [
      ...prev,
      {
        id: res.id!,
        title: title.trim(),
        board_column_id: columnId,
        sort_order: inColumn(columnId, prev).length,
        status: column.task_status ?? "todo",
        source: "manual",
        jira_issue_key: null,
        estimate_hours: null,
        due_date: null,
        assignee_name: null,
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

      <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {columns.map((column) => {
          const list = inColumn(column.id);
          return (
            <section
              key={column.id}
              aria-label={column.name}
              className="flex w-72 shrink-0 flex-col rounded-xl bg-subtle"
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                // Över tom yta i kolumnen = lägg sist
                if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.dropzone) {
                  setTarget({ columnId: column.id, index: list.length });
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
                      setTarget({ columnId: column.id, index: after ? i + 1 : i });
                    }}
                  >
                    {target?.columnId === column.id && target.index === i && <DropLine />}
                    <Card
                      card={card}
                      dragging={dragId === card.id}
                      onDragStart={() => setDragId(card.id)}
                      onDragEnd={reset}
                    />
                  </li>
                ))}
                {target?.columnId === column.id && target.index === list.length && <DropLine />}
                {list.length === 0 && !target && (
                  <li data-dropzone="true" className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-muted">
                    Inga kort
                  </li>
                )}
              </ol>

              <AddCard onAdd={(title) => add(column.id, title)} />
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Card({
  card,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  card: BoardCard;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const done = card.status === "done";
  const due = card.due_date
    ? new Date(card.due_date + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" })
    : null;
  const hasMeta = card.jira_issue_key || card.estimate_hours || due || card.assignee_name;

  return (
    <article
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
      {hasMeta && (
        <div className="mt-2 flex items-center gap-2 text-[11px] text-muted">
          {card.jira_issue_key && (
            <span className="rounded bg-leaf-100 px-1.5 py-0.5 font-medium text-leaf-900">{card.jira_issue_key}</span>
          )}
          {card.estimate_hours != null && <span>{card.estimate_hours} h</span>}
          {due && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={12} />
              {due}
            </span>
          )}
          {card.assignee_name && <Avatar name={card.assignee_name} />}
        </div>
      )}
    </article>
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

function Avatar({ name }: { name: string }) {
  const initials = name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <span
      title={name}
      className="ml-auto grid size-5 place-items-center rounded-full bg-primary-soft text-[10px] font-medium text-primary"
    >
      {initials}
    </span>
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
