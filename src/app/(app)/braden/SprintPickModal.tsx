"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, useTransition, useRef } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { GripVertical, Minus, Plus, X } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { Notice } from "@/components/Notice";
import { PersonFilter, TaskSearch, matchesSearch } from "@/components/PersonFilter";
import { formatHours } from "@/lib/format";
import { t, type Locale } from "@/lib/i18n";
import { startSprint } from "@/lib/actions/sprints";
import { saveSprintPrep, type PrepColumn, type PrepTask } from "@/lib/actions/sprintPrep";
import type { Person, Sprint } from "@/lib/types";
import { read } from "@/lib/read";
import { safeAction } from "@/lib/safeAction";

type Zone = "sprint" | "backlog";

// Dra och släpp bara med mus – på pekskärm används plus/minus (iOS drar annars när man vill skrolla)
const FINE = "(pointer: fine)";
const subscribeFine = (cb: () => void) => {
  const m = window.matchMedia(FINE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
const NEW = "new";

/**
 * Stor modal för att välja sprint: din sprint överst och backloggen under. Dra ärenden mellan dem
 * (som i projektets backlog). "Klar" sparar valet – sprinten startas sedan med "Starta sprint".
 */
export function SprintPickModal({
  projectId,
  people,
  plannedSprint,
  sprintCount,
  todayISO,
  locale,
  onClose,
}: {
  projectId: string;
  people: Person[];
  plannedSprint: Sprint | null;
  sprintCount: number;
  todayISO: string;
  locale: Locale;
  onClose: () => void;
}) {
  const [tasks, setTasks] = useState<PrepTask[] | null>(null);
  // Vilken sprint varje ärende ligger i (null = backloggen)
  const [placed, setPlaced] = useState<Record<string, string | null>>({});
  const [planned, setPlanned] = useState<{ id: string; name: string; ends_on: string | null }[]>([]);
  const [columns, setColumns] = useState<PrepColumn[]>([]);
  // Personer att visa sprintens timmar för (tomt = alla)
  const [personFilter, setPersonFilter] = useState<Set<string>>(new Set());
  // Sprinten som konfigureras: en förberedd (dess id) eller "new" = en ny
  const [selected, setSelected] = useState<string>(plannedSprint?.id ?? NEW);
  const [name, setName] = useState(plannedSprint?.name ?? `Sprint ${sprintCount + 1}`);
  // Förslag: två veckor (sista dagen = om 13 dagar)
  const defaultEnd = new Date(Date.parse(todayISO) + 13 * 86_400_000).toISOString().slice(0, 10);
  const [endsOn, setEndsOn] = useState(plannedSprint?.ends_on ?? defaultEnd);
  const [query, setQuery] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Zone | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const canDrag = useSyncExternalStore(subscribeFine, () => window.matchMedia(FINE).matches, () => false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, onClose);

  useEffect(() => {
    let alive = true;
    read("getSprintPrep", projectId).then((d) => {
      if (!alive) return;
      setTasks(d.backlog);
      setPlanned(d.planned);
      setColumns(d.columns);
      setPlaced(Object.fromEntries(d.backlog.map((x) => [x.id, x.sprint_id])));
    }).catch(() => {
      // Hämtningen gick inte (nätet, ny version): visa en tom lista i stället för att hänga på "Hämtar …"
      if (alive) setTasks([]);
    });
    return () => {
      alive = false;
    };
  }, [projectId]);

  const sprintTasks = useMemo(() => (tasks ?? []).filter((x) => placed[x.id] === selected), [tasks, placed, selected]);
  const backlogTasks = useMemo(() => (tasks ?? []).filter((x) => !placed[x.id] && matchesSearch(x, query)), [tasks, placed, query]);
  // Personfiltret gäller sprintens lista och timmar
  const sprintPeople = useMemo(() => new Set(sprintTasks.map((x) => x.assignee_id ?? "none")), [sprintTasks]);
  // Personer som inte längre har något i sprinten räknas inte (annars blir listan tom utan förklaring)
  const activeFilter = [...personFilter].filter((id) => sprintPeople.has(id));
  const shownSprint = activeFilter.length ? sprintTasks.filter((x) => activeFilter.includes(x.assignee_id ?? "none")) : sprintTasks;
  // Timmar kvar (estimat minus registrerat) per kolumn på brädet: Att göra, Pågår, Granskning …
  const left = (x: PrepTask) => Math.max(0, x.hours - x.spent);
  const firstColumn = columns[0]?.id;
  const byColumn = columns.map((c) => ({
    ...c,
    hours: shownSprint.filter((x) => (columns.some((k) => k.id === x.column_id) ? x.column_id : firstColumn) === c.id).reduce((sum, x) => sum + left(x), 0),
  }));
  const hoursLeft = shownSprint.reduce((sum, x) => sum + left(x), 0);

  const place = (id: string, zone: Zone) => setPlaced((prev) => ({ ...prev, [id]: zone === "sprint" ? selected : null }));

  /** Byt till en annan förberedd sprint (eller en ny). Ej sparade flyttar nollställs. */
  const choose = (key: string) => {
    if (key === selected) return;
    const s = planned.find((x) => x.id === key);
    setSelected(key);
    setName(s?.name ?? `Sprint ${sprintCount + 1}`);
    setEndsOn(s?.ends_on ?? defaultEnd);
    setPlaced(Object.fromEntries((tasks ?? []).map((x) => [x.id, x.sprint_id])));
    setError(null);
  };

  const done = () =>
    startTransition(async () => {
      const saved = await safeAction(saveSprintPrep(projectId, selected === NEW ? null : selected, name, endsOn || null, sprintTasks.map((x) => x.id)));
      if (saved.error || !saved.id) return setError(saved.error ?? t(locale, "Sprinten kunde inte sparas."));
      // Finns flera förberedda sprintar måste vi säga vilken som ska startas
      const several = planned.length + (selected === NEW ? 1 : 0) > 1;
      const res = await safeAction(startSprint(projectId, name, endsOn || null, several ? saved.id : undefined));
      if (res.error) return setError(res.error);
      onClose();
    });

  const zoneProps = (zone: Zone) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragId) return;
      e.preventDefault();
      setOver(zone);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (dragId) place(dragId, zone);
      setDragId(null);
      setOver(null);
    },
  });

  const row = (task: PrepTask, zone: Zone) => {
    const p = people.find((x) => x.id === task.assignee_id);
    return (
      <li
        key={task.id}
        draggable={canDrag}
        data-drag-id={task.id}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", task.id);
          setDragId(task.id);
        }}
        onDragEnd={() => {
          setDragId(null);
          setOver(null);
        }}
        className={`group flex items-center gap-2 py-2 pl-3 pr-2 text-sm hover:bg-subtle sm:gap-3 sm:pl-2 sm:pr-3 ${canDrag ? "cursor-grab" : ""} ${dragId === task.id ? "opacity-40" : ""}`}
      >
        {canDrag && <GripVertical size={14} className="shrink-0 text-line-strong opacity-0 group-hover:opacity-100" aria-hidden />}
        {task.key && <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{task.key}</span>}
        <span className="min-w-0 flex-1 truncate">{task.title}</span>
        {task.epic_name && <span className="hidden shrink-0 text-xs text-muted sm:inline">{task.epic_name}</span>}
        {task.hours > 0 && <span className="shrink-0 text-xs tabular-nums text-muted">{formatHours(task.hours)}</span>}
        <Avatar name={p ? (p.full_name ?? p.email) : null} src={p?.avatar_url} />
        <button
          type="button"
          onClick={() => place(task.id, zone === "sprint" ? "backlog" : "sprint")}
          aria-label={zone === "sprint" ? t(locale, "Ta bort från sprinten") : t(locale, "Lägg i sprinten")}
          title={zone === "sprint" ? t(locale, "Ta bort från sprinten") : t(locale, "Lägg i sprinten")}
          className="grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-line hover:text-ink sm:size-auto sm:p-1"
        >
          {zone === "sprint" ? <Minus size={14} /> : <Plus size={14} />}
        </button>
      </li>
    );
  };

  // Portal till <body>: annars hamnar rutan under docken och fel på sidan (inuti brädets behållare)
  return createPortal(
    <>
      <div className="fixed inset-0 z-40 scrim-dim" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sprint-pick-title"
        className="fixed inset-0 z-50 flex flex-col bg-surface pt-[env(safe-area-inset-top)] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-[min(46rem,90dvh)] sm:w-[min(56rem,94vw)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border sm:border-line sm:pt-0 sm:shadow-lg"
      >
        <header className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-6">
          <h2 id="sprint-pick-title" className="font-display text-lg font-medium">
            {t(locale, "Konfigurera sprint")}
          </h2>
          <button type="button" onClick={onClose} aria-label={t(locale, "Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          {planned.length > 0 && (
            <div role="group" aria-label={t(locale, "Förberedda sprintar")} className="flex flex-wrap items-center gap-1.5">
              {planned.map((s) => (
                <SprintChip key={s.id} active={selected === s.id} onClick={() => choose(s.id)}>
                  {s.name}
                </SprintChip>
              ))}
              <SprintChip active={selected === NEW} onClick={() => choose(NEW)}>
                <Plus size={12} aria-hidden /> {t(locale, "Ny sprint")}
              </SprintChip>
            </div>
          )}
          <section aria-label={t(locale, "Din sprint")} {...zoneProps("sprint")}>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label={t(locale, "Sprintens namn")}
                className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium outline-none focus:border-primary sm:w-56 sm:flex-none"
              />
              <input
                type="date"
                value={endsOn}
                onChange={(e) => setEndsOn(e.target.value)}
                aria-label={t(locale, "Slutdatum")}
                className="min-w-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
            {sprintTasks.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
                <PersonFilter people={people} assigned={sprintPeople} value={personFilter} onChange={setPersonFilter} />
                <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm sm:ml-auto">
                  {byColumn.map((c) => (
                    <div key={c.id} className="flex items-baseline gap-1.5">
                      <dt className="text-muted">{c.name}</dt>
                      <dd className="font-medium tabular-nums">{formatHours(c.hours)}</dd>
                    </div>
                  ))}
                  <div className="flex items-baseline gap-1.5 border-l border-line pl-5">
                    <dt className="text-muted">{t(locale, "Kvar")}</dt>
                    <dd className="font-medium tabular-nums">{formatHours(hoursLeft)}</dd>
                  </div>
                </dl>
              </div>
            )}
            <ul className={`mt-2 flex min-h-20 flex-col divide-y divide-line rounded-xl border border-dashed bg-surface ${over === "sprint" ? "border-primary" : "border-line"}`}>
              {!tasks && <li className="flex flex-1 items-center justify-center px-5 py-3 text-center text-sm text-muted">{t(locale, "Hämtar backloggen…")}</li>}
              {tasks && sprintTasks.length === 0 && (
                <li className="flex flex-1 items-center justify-center px-4 py-3 text-center text-sm text-muted sm:px-5">
                  {canDrag ? t(locale, "Dra hit ärenden från backloggen.") : t(locale, "Lägg till ärenden från backloggen med +.")}
                </li>
              )}
              {shownSprint.map((x) => row(x, "sprint"))}
            </ul>
          </section>

          <section aria-label="Backlog" {...zoneProps("backlog")}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 className="font-medium">Backlog</h3>
              <span className="ml-auto max-sm:w-full max-sm:[&_input]:w-full">
                <TaskSearch value={query} onChange={setQuery} />
              </span>
            </div>
            <ul className={`mt-1 flex min-h-20 flex-col divide-y divide-line rounded-lg transition-colors ${over === "backlog" ? "bg-primary-soft/40" : ""}`}>
              {tasks && backlogTasks.length === 0 && (
                <li className="flex flex-1 items-center py-3 text-sm text-muted">{tasks.length === 0 || !query ? t(locale, "Backloggen är tom.") : t(locale, "Inga träffar.")}</li>
              )}
              {backlogTasks.map((x) => row(x, "backlog"))}
            </ul>
          </section>
          {error && <Notice tone="error">{error}</Notice>}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:py-4">
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            {t(locale, "Avbryt")}
          </button>
          <button
            aria-busy={pending}
            type="button"
            onClick={done}
            disabled={pending || !tasks}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {pending ? t(locale, "Startar…") : t(locale, "Starta sprint")}
          </button>
        </footer>
      </div>
    </>,
    document.body,
  );
}

function SprintChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${
        active ? "border-primary bg-primary-soft text-primary" : "border-line text-ink-2 hover:border-line-strong hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
