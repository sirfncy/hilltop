"use client";

import { Fragment, useState, useTransition } from "react";
import { Check, FolderInput, Plus, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import { addInboxTodo, deleteInboxTodo, moveInboxTodo, planInboxTodo, setInboxTodoDone } from "@/lib/actions/inbox";
import type { InboxTodo } from "@/lib/data/inbox";
import { t, type Locale } from "@/lib/i18n";

type Project = { id: string; name: string; code: string | null };

/** Snabbuppgifter överst i Mitt arbete: saker utan projekt. De kan senare planeras till ett projekt. */
export function TodoList({ initial, projects, locale }: { initial: InboxTodo[]; projects: Project[]; locale: Locale }) {
  const [todos, setTodos] = useState(initial);
  // Ny uppgift från Skapa-menyn (eller en annan flik): ta emot serverns lista när den ändras
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setTodos(initial);
  }
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [planning, setPlanning] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  // Den som nyss bockats av: bara där ritas bocken (inte på alla klara när sidan laddas)
  const [fresh, setFresh] = useState<string | null>(null);

  const fail = (msg: string | undefined, restore: () => void) => {
    if (msg) {
      setError(msg);
      restore();
    } else setError(null);
  };

  const add = () => {
    const title = text.trim();
    if (!title) return;
    const tempId = `tmp-${Date.now()}`;
    setTodos([...todos, { id: tempId, title, done: false, position: Date.now() / 1000 }]);
    setText("");
    startTransition(async () => {
      const res = await addInboxTodo(title);
      if (res.error || !res.id) fail(res.error ?? t(locale, "Kunde inte spara."), () => setTodos((cur) => cur.filter((x) => x.id !== tempId)));
      else {
        setError(null);
        setTodos((cur) => cur.map((x) => (x.id === tempId ? { ...x, id: res.id! } : x)));
      }
    });
  };
  // En rad som inte hunnit sparas än har inget riktigt id – vänta tills den har det
  const unsaved = (id: string) => id.startsWith("tmp-");
  const toggle = (todo: InboxTodo) => {
    if (unsaved(todo.id)) return;
    const prev = todos;
    const set = (done: boolean) => setTodos((cur) => cur.map((x) => (x.id === todo.id ? { ...x, done } : x)));
    set(!todo.done);
    if (!todo.done) setFresh(todo.id);
    startTransition(async () => fail((await setInboxTodoDone(todo.id, !todo.done)).error, () => setTodos(prev)));
  };
  const remove = (id: string) => {
    if (unsaved(id)) return;
    const at = todos.findIndex((x) => x.id === id);
    const removed = todos[at];
    if (!removed) return;
    setTodos(todos.filter((x) => x.id !== id));
    // Går det fel läggs bara den här uppgiften tillbaka – annat som hunnit ändras under tiden ligger kvar
    const putBack = () => setTodos((cur) => (cur.some((x) => x.id === id) ? cur : [...cur.slice(0, at), removed, ...cur.slice(at)]));
    startTransition(async () => fail((await deleteInboxTodo(id)).error, putBack));
  };
  const plan = (id: string, projectId: string) => {
    if (!projectId || unsaved(id)) return;
    const prev = todos;
    setPlanning(null);
    setTodos(todos.filter((x) => x.id !== id));
    startTransition(async () => fail((await planInboxTodo(id, projectId)).error, () => setTodos(prev)));
  };

  const open = todos.filter((x) => !x.done).sort((a, b) => a.position - b.position);
  const done = todos.filter((x) => x.done);

  // Dra en öppen uppgift till en ny plats. "gap" är var den hamnar: före uppgiften med det id:t, eller sist.
  const [dragId, setDragId] = useState<string | null>(null);
  const [gap, setGap] = useState<string | "end" | null>(null);
  const drop = () => {
    const id = dragId;
    const target = gap;
    setDragId(null);
    setGap(null);
    if (!id || !target || target === id) return;
    const rest = open.filter((x) => x.id !== id);
    const at = target === "end" ? rest.length : rest.findIndex((x) => x.id === target);
    if (at < 0) return;
    if (open.findIndex((x) => x.id === id) === at) return; // samma plats som förut
    const before = rest[at - 1]?.position;
    const after = rest[at]?.position;
    const position = before == null ? (after == null ? 0 : after - 1) : after == null ? before + 1 : (before + after) / 2;
    const prev = todos;
    setTodos(todos.map((x) => (x.id === id ? { ...x, position } : x)));
    startTransition(async () => fail((await moveInboxTodo(id, position)).error, () => setTodos(prev)));
  };

  return (
    <section className="mb-10" aria-label={t(locale, "Snabbuppgifter")}>
      <h2 className="mb-3 font-medium">
        {t(locale, "Snabbuppgifter")} <span className="font-normal text-muted">({todos.filter((x) => !x.done).length})</span>
      </h2>
      <div className="rounded-xl border border-line bg-surface transition-[border-color,box-shadow] has-[form_input:focus-visible]:border-primary has-[form_input:focus-visible]:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-focus)_25%,transparent)]">
        {todos.length > 0 && (
          <ul className="divide-y divide-line">
            {[...open, ...done].map((todo, i) => {
              const movable = !todo.done && !unsaved(todo.id) && open.length > 1;
              // Över den övre halvan av en rad hamnar uppgiften före den, över den nedre efter
              const over = (e: React.DragEvent<HTMLLIElement>) => {
                if (!dragId) return;
                e.preventDefault();
                if (todo.done) return setGap("end");
                const r = e.currentTarget.getBoundingClientRect();
                const next = open[open.findIndex((x) => x.id === todo.id) + 1];
                setGap(e.clientY < r.top + r.height / 2 ? todo.id : (next?.id ?? "end"));
              };
              return (
              <Fragment key={todo.id}>
              {dragId && (gap === todo.id || (gap === "end" && i === open.length)) && <li className="drop-gap drop-gap-row" aria-hidden onDragOver={(e) => e.preventDefault()} onDrop={drop} />}
              <li
                draggable={movable}
                data-drag-id={todo.id}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/plain", todo.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDragId(todo.id);
                  setGap(todo.id);
                }}
                onDragOver={over}
                onDrop={drop}
                onDragEnd={() => {
                  setDragId(null);
                  setGap(null);
                }}
                className={`group flex items-center gap-3 px-5 py-2.5 transition-colors first:rounded-t-[11px] hover:bg-subtle/60 ${movable ? "cursor-grab" : ""} ${dragId === todo.id ? "opacity-40" : ""}`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={todo.done}
                  aria-label={todo.title}
                  onClick={() => toggle(todo)}
                  className={`flex size-5 shrink-0 items-center justify-center rounded border ${todo.done ? "border-primary bg-primary text-on-primary" : "border-line-strong hover:border-primary"}`}
                >
                  {todo.done && <Check size={13} strokeWidth={3} className={fresh === todo.id ? "check-draw" : undefined} />}
                </button>
                <span className={`min-w-0 flex-1 text-sm ${todo.done ? "text-muted line-through" : ""}`}>{todo.title}</span>
                {planning === todo.id ? (
                  // Fältet är 32 px, ikonerna 26 px: negativ marginal så att raden inte växer
                  <div className="-my-[3px] w-56 shrink-0">
                    <SearchSelect
                      autoFocus
                      size="sm"
                      label={t(locale, "Välj projekt")}
                      placeholder={t(locale, "Välj projekt")}
                      options={projects.map((p) => ({ value: p.id, label: p.name }))}
                      value=""
                      onChange={(id) => id && plan(todo.id, id)}
                      onBlur={() => setPlanning(null)}
                    />
                  </div>
                ) : (
                  <span className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                    {!todo.done && projects.length > 0 && (
                      <button type="button" onClick={() => setPlanning(todo.id)} title={t(locale, "Planera till projekt")} aria-label={t(locale, "Planera till projekt")} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink">
                        <FolderInput size={14} />
                      </button>
                    )}
                    <button type="button" onClick={() => remove(todo.id)} title={t(locale, "Ta bort")} aria-label={t(locale, "Ta bort")} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink">
                      <X size={14} />
                    </button>
                  </span>
                )}
              </li>
              </Fragment>
              );
            })}
            {dragId && gap === "end" && done.length === 0 && <li className="drop-gap drop-gap-row" aria-hidden onDragOver={(e) => e.preventDefault()} onDrop={drop} />}
          </ul>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className={`flex items-center gap-3 px-5 py-3 ${todos.length > 0 ? "border-t border-line" : ""}`}
        >
          <Plus size={16} className="shrink-0 text-muted" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            placeholder={t(locale, "Lägg till något som behöver göras")}
            aria-label={t(locale, "Lägg till något som behöver göras")}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none! placeholder:text-muted focus-visible:shadow-none!"
          />
        </form>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-alert">{error}</p>}
    </section>
  );
}
