"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, Check, Link2, PenTool as Figma, Plus, Search, X } from "lucide-react";
import {
  addChecklistItem,
  createSubtask,
  deleteChecklistItem,
  deleteTask,
  linkTasks,
  searchTasks,
  setSubtaskDone,
  unlinkTasks,
  updateChecklistItem,
} from "@/lib/actions/tasks";
import { formatHours } from "@/lib/format";
import type { ChecklistItem, Person, TaskRef } from "@/lib/types";
import { AssigneeMenu } from "./AssigneeMenu";
import { QuickCreate } from "./QuickCreate";
import { useClickOutside } from "./TaskBits";

const heading = "text-xs font-medium uppercase tracking-wider text-muted";

/** Rund bock – klar / inte klar. */
function DoneBox({ done, label, onToggle }: { done: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      onClick={onToggle}
      className={`grid size-4 shrink-0 place-items-center rounded-full border transition-colors ${
        done ? "border-leaf-700 bg-leaf-700 text-white" : "border-line-strong hover:border-leaf-700"
      }`}
    >
      {done && <Check size={10} strokeWidth={3} />}
    </button>
  );
}

// ---------- Deluppgifter ----------
export function Subtasks({
  taskId,
  items,
  people,
  meId,
  onChange,
  onOpen,
}: {
  taskId: string;
  items: TaskRef[];
  people: Person[];
  meId: string | null;
  onChange: (items: TaskRef[]) => void;
  onOpen: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = items.filter((s) => s.status === "done").length;
  const hours = items.reduce((s, t) => s + (t.estimate_hours ?? 0), 0);

  const toggle = async (s: TaskRef) => {
    const next = s.status === "done" ? "todo" : "done";
    onChange(items.map((i) => (i.id === s.id ? { ...i, status: next } : i)));
    const res = await setSubtaskDone(s.id, next === "done");
    if (res.error) {
      setError(res.error);
      onChange(items);
    }
  };

  return (
    <section className="mt-6">
      <div className="flex items-center gap-2">
        <h3 className={heading}>Deluppgifter</h3>
        {items.length > 0 && (
          <span className="text-xs text-muted">
            {done}/{items.length}
            {hours > 0 && ` · ${formatHours(hours)}`}
          </span>
        )}
      </div>
      {items.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {items.map((s) => (
            <li key={s.id} className="group flex items-center gap-2.5 px-3 py-2 text-sm">
              <DoneBox done={s.status === "done"} label={`Klar: ${s.title}`} onToggle={() => toggle(s)} />
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                className={`min-w-0 flex-1 truncate text-left hover:underline ${s.status === "done" ? "text-muted line-through" : ""}`}
              >
                {s.title}
              </button>
              {s.estimate_hours != null && <span className="shrink-0 text-xs text-muted">{formatHours(s.estimate_hours)}</span>}
              <AssigneeMenu people={people} value={s.assignee_id ?? null} onChange={() => onOpen(s.id)} />
              <button
                type="button"
                aria-label={`Ta bort ${s.title}`}
                onClick={async () => {
                  onChange(items.filter((i) => i.id !== s.id));
                  const res = await deleteTask(s.id);
                  if (res.error) {
                    setError(res.error);
                    onChange(items);
                  }
                }}
                className="rounded p-0.5 text-muted opacity-0 hover:text-alert focus:opacity-100 group-hover:opacity-100"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <div className="mt-2">
          <QuickCreate
            people={people}
            meId={meId}
            autoFocus
            placeholder="Ny deluppgift"
            onCancel={() => setAdding(false)}
            onCreate={async (input) => {
              const res = await createSubtask(taskId, input);
              if (res.error || !res.task) return res.error ?? "Kunde inte skapas.";
              onChange([...items, res.task]);
            }}
          />
        </div>
      ) : (
        <AddButton onClick={() => setAdding(true)}>Lägg till deluppgift</AddButton>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-alert">{error}</p>}
    </section>
  );
}

// ---------- Checklista ----------
export function Checklist({ taskId, items, onChange }: { taskId: string; items: ChecklistItem[]; onChange: (items: ChecklistItem[]) => void }) {
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const done = items.filter((i) => i.done).length;

  const add = async () => {
    const clean = text.trim();
    if (!clean) return setAdding(false);
    setText("");
    const res = await addChecklistItem(taskId, clean);
    if (res.item) onChange([...items, res.item]);
  };

  return (
    <section className="mt-6">
      <div className="flex items-center gap-2">
        <h3 className={heading}>Checklista</h3>
        {items.length > 0 && (
          <span className="text-xs text-muted">
            {done}/{items.length}
          </span>
        )}
      </div>
      {items.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {items.map((item) => (
            <li key={item.id} className="group flex items-center gap-2.5 rounded-md px-1 py-1 text-sm hover:bg-subtle">
              <DoneBox
                done={item.done}
                label={item.text}
                onToggle={() => {
                  onChange(items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)));
                  updateChecklistItem(item.id, { done: !item.done });
                }}
              />
              <span className={`min-w-0 flex-1 ${item.done ? "text-muted line-through" : ""}`}>{item.text}</span>
              <button
                type="button"
                aria-label={`Ta bort ${item.text}`}
                onClick={() => {
                  onChange(items.filter((i) => i.id !== item.id));
                  deleteChecklistItem(item.id);
                }}
                className="rounded p-0.5 text-muted opacity-0 hover:text-alert focus:opacity-100 group-hover:opacity-100"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setAdding(false);
            }
          }}
          onBlur={() => (text.trim() ? add() : setAdding(false))}
          placeholder="Ny punkt – Enter sparar"
          aria-label="Ny punkt i checklistan"
          className="mt-2 w-full rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
        />
      ) : (
        <AddButton onClick={() => setAdding(true)}>Lägg till punkt</AddButton>
      )}
    </section>
  );
}

// ---------- Länkade ärenden ----------
export function LinkedTasks({
  taskId,
  items,
  onChange,
  onOpen,
}: {
  taskId: string;
  items: TaskRef[];
  onChange: (items: TaskRef[]) => void;
  onOpen: (id: string) => void;
}) {
  const [picking, setPicking] = useState(false);

  return (
    <section className="mt-6">
      <h3 className={heading}>Länkade ärenden</h3>
      {items.length > 0 && (
        <ul className="mt-2 space-y-1">
          {items.map((t) => (
            <li key={t.id} className="group flex items-center gap-2 text-sm">
              <button
                type="button"
                onClick={() => onOpen(t.id)}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-subtle"
              >
                <Link2 size={14} className="shrink-0 text-muted" />
                {t.key && <span className="shrink-0 rounded bg-leaf-100 px-1.5 py-px text-[11px] font-medium text-leaf-900">{t.key}</span>}
                <span className={`truncate ${t.status === "done" ? "text-muted line-through" : ""}`}>{t.title}</span>
                <ArrowUpRight size={13} className="shrink-0 text-muted opacity-0 group-hover:opacity-100" />
              </button>
              <button
                type="button"
                aria-label={`Ta bort länken till ${t.title}`}
                onClick={() => {
                  onChange(items.filter((i) => i.id !== t.id));
                  unlinkTasks(taskId, t.id);
                }}
                className="rounded p-0.5 text-muted opacity-0 hover:text-alert focus:opacity-100 group-hover:opacity-100"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {picking ? (
        <TaskPicker
          excludeIds={[taskId, ...items.map((i) => i.id)]}
          onClose={() => setPicking(false)}
          onPick={async (t) => {
            setPicking(false);
            onChange([...items, t]);
            const res = await linkTasks(taskId, t.id);
            if (res.error) onChange(items);
          }}
        />
      ) : (
        <AddButton onClick={() => setPicking(true)}>Länka ärende</AddButton>
      )}
    </section>
  );
}

function TaskPicker({ excludeIds, onPick, onClose }: { excludeIds: string[]; onPick: (t: TaskRef) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TaskRef[]>([]);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useClickOutside(root, true, onClose);

  const search = (q: string) => {
    setQuery(q);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const found = await searchTasks(q);
      setResults(found.filter((t) => !excludeIds.includes(t.id)));
      setActive(0);
    }, 180);
  };

  return (
    <div ref={root} className="mt-2 rounded-lg border border-line bg-surface shadow-sm">
      <div className="relative border-b border-line">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          autoFocus
          value={query}
          onFocus={() => !results.length && search(query)}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setActive((a) => Math.min(results.length - 1, a + 1));
            if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
            if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              onPick(results[active]);
            }
          }}
          placeholder="Sök titel eller nyckel, t.ex. HIL-12"
          aria-label="Sök ärende att länka"
          className="w-full bg-transparent py-2 pl-8 pr-3 text-sm outline-none placeholder:text-muted"
        />
      </div>
      <ul className="max-h-56 overflow-y-auto p-1">
        {results.length === 0 && <li className="px-2 py-1.5 text-sm text-muted">{query ? "Inga träffar" : "Skriv för att söka"}</li>}
        {results.map((t, i) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onPick(t)}
              onMouseEnter={() => setActive(i)}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${i === active ? "bg-subtle" : ""}`}
            >
              {t.key && <span className="shrink-0 text-xs text-muted">{t.key}</span>}
              <span className="truncate">{t.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Figma ----------
/** Figma-länk högt upp i panelen: en knapp som öppnar filen, eller ett fält för att klistra in. */
export function FigmaLink({ value, onSave }: { value: string | null; onSave: (url: string | null) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value ?? "");

  if (value && !editing) {
    return (
      <div className="group mt-3 flex items-center gap-2">
        <a
          href={value}
          target="_blank"
          rel="noreferrer"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-line px-3 py-2 text-sm hover:border-line-strong hover:bg-subtle"
        >
          <Figma size={16} className="shrink-0" />
          <span className="font-medium">Öppna i Figma</span>
          <span className="min-w-0 truncate text-xs text-muted">{figmaName(value)}</span>
          <ArrowUpRight size={14} className="ml-auto shrink-0 text-muted" />
        </a>
        <button type="button" onClick={() => setEditing(true)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-ink">
          Ändra
        </button>
      </div>
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="mt-3 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
      >
        <Figma size={13} />
        Lägg till Figma-länk
      </button>
    );
  }

  const save = async () => {
    setEditing(false);
    const clean = text.trim() || null;
    if (clean !== value) await onSave(clean);
  };
  return (
    <input
      autoFocus
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          setText(value ?? "");
          setEditing(false);
        }
      }}
      placeholder="Klistra in länk från Figma (Dela → Kopiera länk)"
      aria-label="Figma-länk"
      className="mt-3 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
    />
  );
}

function figmaName(url: string) {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return decodeURIComponent(parts[2] ?? "").replace(/-/g, " ");
  } catch {
    return "";
  }
}

// ---------- Deadline ----------
export function DeadlineInput({ value, onSave }: { value: string | null; onSave: (date: string | null) => void }) {
  const today = new Date().toLocaleDateString("sv-SE");
  const overdue = value != null && value < today;
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="date"
        value={value ?? ""}
        onChange={(e) => onSave(e.target.value || null)}
        aria-label="Deadline"
        className={`rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm outline-none hover:border-line focus:border-primary ${
          value ? (overdue ? "text-alert" : "") : "text-muted"
        }`}
      />
      {value && (
        <button type="button" aria-label="Ta bort deadline" onClick={() => onSave(null)} className="rounded p-0.5 text-muted hover:text-ink">
          <X size={13} />
        </button>
      )}
    </span>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
    >
      <Plus size={13} />
      {children}
    </button>
  );
}
