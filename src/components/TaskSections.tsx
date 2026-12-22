"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarPlus, Check, Search, X } from "lucide-react";
import {
  addChecklistItem,
  createSubtask,
  deleteChecklistItem,
  deleteTask,
  linkTasks,
  setSubtaskDone,
  unlinkTasks,
  updateChecklistItem,
  updateTask,
} from "@/lib/actions/tasks";
import { formatHours } from "@/lib/format";
import type { ChecklistItem, Person, TaskRef } from "@/lib/types";
import { AssigneeMenu } from "./AssigneeMenu";
import { QuickCreate } from "./QuickCreate";
import { TaskChip } from "./TaskChip";
import { useClickOutside } from "./TaskBits";
import { useTimeZone } from "./TimeZoneProvider";
import { todayInTz } from "@/lib/timezone";
import { useT } from "./LocaleProvider";
import { taskAhead } from "@/lib/ahead";
import { read } from "@/lib/read";
import { safeAction } from "@/lib/safeAction";
import { useConfirmClick } from "@/lib/hooks/useConfirmClick";

const heading = "text-sm font-medium text-ink";

/** Rund bock – klar / inte klar. */
function DoneBox({ done, label, onToggle }: { done: boolean; label: string; onToggle: () => void }) {
  // Bocken ritas bara när man bockar av här – inte på allt som redan var klart när panelen öppnades
  const [wasDone] = useState(done);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      onClick={onToggle}
      className={`grid size-5 shrink-0 place-items-center rounded-full border transition-colors ${
        done ? "border-leaf-700 bg-leaf-700 text-on-primary" : "border-line-strong hover:border-leaf-700"
      }`}
    >
      {done && <Check size={12} strokeWidth={3} className={wasDone ? undefined : "check-draw"} />}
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
  adding,
  onAddingChange,
}: {
  taskId: string;
  items: TaskRef[];
  people: Person[];
  meId: string | null;
  onChange: (items: TaskRef[]) => void;
  onOpen: (id: string) => void;
  adding: boolean;
  onAddingChange: (v: boolean) => void;
}) {
  const tr = useT();
  const setAdding = onAddingChange;
  const [error, setError] = useState<string | null>(null);
  const { asking, confirm } = useConfirmClick();
  const done = items.filter((s) => s.status === "done").length;
  const hours = items.reduce((s, t) => s + (t.estimate_hours ?? 0), 0);

  if (items.length === 0 && !adding) return null;

  const toggle = async (s: TaskRef) => {
    const next = s.status === "done" ? "todo" : "done";
    onChange(items.map((i) => (i.id === s.id ? { ...i, status: next } : i)));
    const res = await safeAction(setSubtaskDone(s.id, next === "done"));
    if (res.error) {
      setError(res.error);
      onChange(items);
    }
  };

  // Byt ansvarig direkt på raden (sparas, och backas om det inte gick)
  const assign = async (s: TaskRef, assigneeId: string | null) => {
    onChange(items.map((i) => (i.id === s.id ? { ...i, assignee_id: assigneeId } : i)));
    const res = await safeAction(updateTask(s.id, { assignee_id: assigneeId }));
    if (res.error) {
      setError(res.error);
      onChange(items);
    }
  };

  return (
    <section className="mt-6">
      <div className="flex items-center gap-2">
        <h3 className={heading}>{tr("Deluppgifter")}</h3>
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
            <li key={s.id} {...taskAhead.hover(s.id)} className="group flex items-center gap-2.5 px-3 py-2 text-sm">
              <DoneBox done={s.status === "done"} label={tr("Klar: {title}", { title: s.title })} onToggle={() => toggle(s)} />
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                className={`min-w-0 flex-1 truncate text-left hover:underline ${s.status === "done" ? "text-muted line-through" : ""}`}
              >
                {s.title}
              </button>
              {s.estimate_hours != null && <span className="shrink-0 text-xs text-muted">{formatHours(s.estimate_hours)}</span>}
              <AssigneeMenu people={people} value={s.assignee_id ?? null} onChange={(id) => assign(s, id)} />
              <button
                type="button"
                aria-label={asking === s.id ? tr("Klicka igen för att ta bort") : tr("Ta bort {name}", { name: s.title })}
                onClick={() =>
                  confirm(s.id, async () => {
                    onChange(items.filter((i) => i.id !== s.id));
                    const res = await safeAction(deleteTask(s.id));
                    setError(res.error ?? null);
                    if (res.error) onChange(items);
                  })
                }
                className={`rounded p-0.5 hover:text-alert focus:opacity-100 group-hover:opacity-100 ${
                  asking === s.id ? "shrink-0 text-xs text-alert" : "text-muted opacity-0"
                }`}
              >
                {asking === s.id ? tr("Klicka igen för att ta bort") : <X size={14} />}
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
            placeholder={tr("Ny deluppgift – estimat är valfritt")}
            onCancel={() => setAdding(false)}
            onCreate={async (input) => {
              const res = await safeAction(createSubtask(taskId, input));
              if (res.error || !res.task) return res.error ?? tr("Kunde inte skapas.");
              onChange([...items, res.task]);
            }}
          />
        </div>
      ) : null}
      {error && <p role="alert" className="mt-1 text-xs text-alert">{error}</p>}
    </section>
  );
}

// ---------- Checklista ----------
export function Checklist({
  taskId,
  items,
  onChange,
  adding,
  onAddingChange,
}: {
  taskId: string;
  items: ChecklistItem[];
  onChange: (items: ChecklistItem[]) => void;
  adding: boolean;
  onAddingChange: (v: boolean) => void;
}) {
  const tr = useT();
  const [text, setText] = useState("");
  const setAdding = onAddingChange;
  const done = items.filter((i) => i.done).length;
  const [error, setError] = useState<string | null>(null);
  // Senaste listan: svaren kommer i efterhand, och två snabba tillägg ska inte skriva över varandra
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  }, [items]);
  if (items.length === 0 && !adding) return null;

  /** Visar ändringen direkt och tar tillbaka den om den inte gick att spara. */
  const save = async (next: ChecklistItem[], run: () => Promise<{ error?: string }>, undo: (now: ChecklistItem[]) => ChecklistItem[]) => {
    latest.current = next;
    onChange(next);
    const res = await safeAction(run());
    setError(res.error ?? null);
    if (res.error) {
      latest.current = undo(latest.current);
      onChange(latest.current);
    }
  };

  const add = async () => {
    const clean = text.trim();
    if (!clean) return setAdding(false);
    setText("");
    const res = await safeAction(addChecklistItem(taskId, clean));
    if (res.item) {
      latest.current = [...latest.current, res.item];
      onChange(latest.current);
      setError(null);
    } else {
      // Inte sparat: lägg tillbaka texten så att den inte går förlorad
      setText(clean);
      setError(res.error ?? tr("Något gick fel. Försök igen."));
    }
  };

  return (
    <section className="mt-6">
      <div className="flex items-center gap-2">
        <h3 className={heading}>{tr("Checklista")}</h3>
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
                onToggle={() =>
                  save(
                    latest.current.map((i) => (i.id === item.id ? { ...i, done: !item.done } : i)),
                    () => updateChecklistItem(item.id, { done: !item.done }),
                    (now) => now.map((i) => (i.id === item.id ? { ...i, done: item.done } : i)),
                  )
                }
              />
              <span className={`min-w-0 flex-1 ${item.done ? "text-muted line-through" : ""}`}>{item.text}</span>
              <button
                type="button"
                aria-label={tr("Ta bort {name}", { name: item.text })}
                onClick={() =>
                  save(
                    latest.current.filter((i) => i.id !== item.id),
                    () => deleteChecklistItem(item.id),
                    (now) => (now.some((i) => i.id === item.id) ? now : [...now, item].sort((a, b) => a.position - b.position)),
                  )
                }
                className="rounded p-0.5 text-muted opacity-0 hover:text-alert focus:opacity-100 group-hover:opacity-100"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-1 px-1 text-xs text-alert">
          {error}
        </p>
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
              e.preventDefault();
              e.stopPropagation();
              setAdding(false);
            }
          }}
          onBlur={() => (text.trim() ? add() : setAdding(false))}
          placeholder={tr("Ny punkt – Enter sparar")}
          aria-label={tr("Ny punkt i checklistan")}
          className="mt-2 w-full rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
        />
      ) : null}
    </section>
  );
}

// ---------- Länkade ärenden ----------
export function LinkedTasks({
  taskId,
  projectId,
  items,
  onChange,
  onOpen,
  picking,
  onPickingChange,
}: {
  taskId: string;
  /** Länkade ärenden ligger alltid i samma projekt */
  projectId: string | null;
  items: TaskRef[];
  onChange: (items: TaskRef[]) => void;
  onOpen: (id: string) => void;
  picking: boolean;
  onPickingChange: (v: boolean) => void;
}) {
  const tr = useT();
  const setPicking = onPickingChange;
  const [error, setError] = useState<string | null>(null);
  if (items.length === 0 && !picking && !error) return null;

  return (
    <section className="mt-6">
      <h3 className={heading}>{tr("Länkade ärenden")}</h3>
      {items.length > 0 && (
        <ul className="mt-2 space-y-1">
          {items.map((t) => (
            <li key={t.id} {...taskAhead.hover(t.id)} className="group flex items-center gap-2 text-sm">
              <div className="flex min-w-0 flex-1">
                <TaskChip title={t.title} taskKey={t.key} status={t.status} onClick={() => onOpen(t.id)} />
              </div>
              <button
                type="button"
                aria-label={tr("Ta bort länken till {title}", { title: t.title })}
                onClick={async () => {
                  onChange(items.filter((i) => i.id !== t.id));
                  const res = await safeAction(unlinkTasks(taskId, t.id));
                  setError(res.error ?? null);
                  if (res.error) onChange(items);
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
          projectId={projectId}
          excludeIds={[taskId, ...items.map((i) => i.id)]}
          onClose={() => setPicking(false)}
          onPick={async (t) => {
            setPicking(false);
            onChange([...items, t]);
            const res = await safeAction(linkTasks(taskId, t.id));
            setError(res.error ?? null);
            if (res.error) onChange(items);
          }}
        />
      ) : null}
      {error && <p role="alert" className="mt-1 text-xs text-alert">{error}</p>}
    </section>
  );
}

function TaskPicker({
  projectId,
  excludeIds,
  onPick,
  onClose,
}: {
  projectId: string | null;
  excludeIds: string[];
  onPick: (t: TaskRef) => void;
  onClose: () => void;
}) {
  const tr = useT();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TaskRef[]>([]);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useClickOutside(root, true, onClose);

  // Bara senaste sökningen får visa sitt svar (ett långsamt äldre svar ska inte skriva över)
  const latest = useRef(0);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const search = (q: string) => {
    setQuery(q);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const id = ++latest.current;
      const found = await read("searchTasks", q, undefined, projectId).catch(() => []);
      if (id !== latest.current) return;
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
          placeholder={tr("Sök ärende i projektet – titel eller nyckel")}
          aria-label={tr("Sök ärende att länka")}
          className="w-full bg-transparent py-2 pl-8 pr-3 text-sm outline-none placeholder:text-muted"
        />
      </div>
      <ul className="max-h-56 overflow-y-auto p-1">
        {results.length === 0 && <li className="px-2 py-1.5 text-sm text-muted">{query ? tr("Inga träffar") : tr("Skriv för att söka")}</li>}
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

// ---------- Deadline ----------
/**
 * Tolkar det du skriver som ett datum. "2026-12-18" som det är; "18" = dag 18 i samma månad;
 * "18/12", "18.12" eller "18 12" = 18 december samma år; "18/12/2027" med år. Annars null.
 */
export function parseDeadline(text: string, base: string): string | null {
  const t = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const [by, bm] = base.split("-").map(Number);
  let y: number, m: number, d: number;
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else {
    const parts = t.split(/[\/.\s-]+/).filter(Boolean).map(Number);
    if (!parts.length || parts.length > 3 || parts.some((n) => !Number.isInteger(n))) return null;
    d = parts[0];
    m = parts[1] ?? bm;
    y = parts[2] ?? by;
    if (y < 100) y += 2000;
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Deadline: skriv om siffrorna (eller bara dagen) och lämna fältet – eller välj i kalendern. */
export function DeadlineInput({ value, onSave }: { value: string | null; onSave: (date: string | null) => void }) {
  const tr = useT();
  const tz = useTimeZone();
  const today = todayInTz(tz);
  const overdue = value != null && value < today;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");
  const [synced, setSynced] = useState(value);
  const picker = useRef<HTMLInputElement>(null);
  if (synced !== value) {
    setSynced(value);
    setDraft(value ?? "");
  }

  // Esc avbryter: fältet lämnas utan att spara det som hann skrivas
  const cancelled = useRef(false);
  const commit = () => {
    setEditing(false);
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (!draft.trim()) {
      if (value) onSave(null);
      return;
    }
    const date = parseDeadline(draft, value ?? today);
    if (!date) return setDraft(value ?? "");
    setDraft(date);
    if (date !== value) onSave(date);
  };

  if (editing || value) {
    return (
      <span className="inline-flex items-center gap-0.5">
        <input
          type="text"
          inputMode="numeric"
          autoFocus={editing && !value}
          value={draft}
          placeholder={today}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.preventDefault(); // panelen runt om ska inte stängas av samma tryck
              e.stopPropagation();
              setDraft(value ?? "");
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
          aria-label={tr("Deadline")}
          className={`h-9 w-[7.5rem] rounded-md border border-transparent bg-transparent px-1.5 text-sm tabular-nums outline-none hover:border-line focus:border-primary ${
            value ? (overdue ? "text-alert" : "") : "text-muted"
          }`}
        />
        {/* Kalendern: ett dolt datumfält som öppnas med knappen */}
        <span className="relative">
          <button
            type="button"
            aria-label={tr("Välj datum i kalendern")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => picker.current?.showPicker?.()}
            className="grid size-7 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink"
          >
            <CalendarPlus size={14} aria-hidden />
          </button>
          <input
            ref={picker}
            type="date"
            tabIndex={-1}
            aria-hidden
            value={value ?? ""}
            onChange={(e) => {
              setEditing(false);
              if (e.target.value) onSave(e.target.value);
            }}
            className="pointer-events-none absolute inset-0 opacity-0"
          />
        </span>
        {value && (
          <button type="button" aria-label={tr("Ta bort deadline")} onClick={() => onSave(null)} className="rounded p-0.5 text-muted hover:text-ink">
            <X size={13} />
          </button>
        )}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      // Samma tomma bricka som "Lägg till epic"
      className="ml-1.5 inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-3 text-xs font-medium text-muted transition-shadow hover:text-ink hover:shadow-sm"
    >
      <CalendarPlus size={12} className="shrink-0" aria-hidden />
      {tr("Lägg till deadline")}
    </button>
  );
}
