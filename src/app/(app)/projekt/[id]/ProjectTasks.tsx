"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRightLeft, CalendarDays, Check, GripVertical, KanbanSquare, Layers, ListTree, Plus, Trash2 } from "lucide-react";
import { AssigneeMenu, Avatar } from "@/components/AssigneeMenu";
import { EpicChip } from "@/components/EpicMenu";
import { FilterMenu } from "@/components/FilterMenu";
import { PersonFilter, TaskSearch, matchesSearch } from "@/components/PersonFilter";
import { SeenIcon, formatSeen } from "@/components/Seen";
import { TaskPanel } from "@/components/TaskPanel";
import { PriorityIcon, useClickOutside } from "@/components/TaskBits";
import { deletePlannedSprint, planNextSprint, setTaskSprint } from "@/lib/actions/projectExtras";
import { reorderTasks } from "@/lib/actions/tasks";
import type { ProjectSprints } from "@/lib/data/projectExtras";
import { formatHours } from "@/lib/format";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import type { BoardCard, Epic, Person, Sprint } from "@/lib/types";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";

const STATUS: Record<BoardCard["status"], { label: string; tone: string }> = {
  inbox: { label: "Inkorg", tone: "bg-subtle text-ink-2" },
  todo: { label: "Att göra", tone: "bg-subtle text-ink-2" },
  in_progress: { label: "Pågår", tone: "bg-sun-100 text-sun-900" },
  done: { label: "Klart", tone: "bg-leaf-100 text-leaf-900" },
};

const BACKLOG = "backlog";
const CLOSED = "closed";

type Show = "" | "todo" | "done";
const number = (c: BoardCard) => Number(c.key?.split("-").pop()) || 0;
const byOrder = (a: BoardCard, b: BoardCard) => (a.list_order ?? 1e9) - (b.list_order ?? 1e9) || number(a) - number(b);
const shortDate = (d: string) => new Date(d + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" });
const hoursOf = (list: BoardCard[]) => list.reduce((s, c) => s + (c.estimate_hours ?? 0) + c.subtasks.hours, 0);

type Section = { key: string; sprint: Sprint | null; kind: "active" | "planned" | "backlog" | "closed"; cards: BoardCard[] };

/**
 * Projektets ärenden som backlog (som i Jira): pågående sprint, kommande sprintar och backloggen.
 * Dra ärenden upp och ner för att ändra ordning, eller in i en sprint för att planera.
 * Filtret "Visa" väljer mellan ärenden att göra, avslutade eller alla.
 */
export function ProjectTasks({
  projectId,
  meId,
  cards: serverCards,
  epics: serverEpics,
  people,
  sprints,
  workMode,
  sprintCount,
  suggestedEnd,
}: {
  projectId: string;
  meId: string | null;
  cards: BoardCard[];
  epics: Epic[];
  people: Person[];
  sprints: ProjectSprints;
  workMode: "sprint" | "continuous";
  sprintCount: number;
  suggestedEnd: string;
}) {
  const { cards, setCards, epics, patch, setSprint, addEpic, error, setError, setOpenId, panel } = useTaskCards(serverCards, serverEpics, people);
  const [show, setShow] = useState<Show>("todo");
  const [query, setQuery] = useState("");
  const [epicFilter, setEpicFilter] = useState("");
  const [personFilter, setPersonFilter] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<{ section: string; index: number } | null>(null);
  const [pending, startTransition] = useTransition();
  const openId = panel?.card.id ?? null;

  const usesSprints = workMode === "sprint";
  const relevant = cards.filter((c) => (show === "todo" ? c.status !== "done" : show === "done" ? c.status === "done" : true));
  const visible = (c: BoardCard) =>
    matchesSearch(c, query) && (!epicFilter || c.epic_id === epicFilter) && (personFilter.size === 0 || personFilter.has(c.assignee_id ?? "none"));
  const assigned = new Set(relevant.map((c) => c.assignee_id ?? "none"));

  // Sektioner: pågående sprint, kommande sprintar, backlog
  const sprintIds = new Set([sprints.active?.id, ...sprints.planned.map((s) => s.id)].filter(Boolean) as string[]);
  const ordered = cards.filter((c) => c.status !== "done").sort(byOrder);
  const closed = cards.filter((c) => c.status === "done").sort((a, b) => number(b) - number(a));
  const openSections: Section[] = usesSprints
    ? [
        ...(sprints.active ? [{ key: sprints.active.id, sprint: sprints.active, kind: "active" as const, cards: ordered.filter((c) => c.sprint_id === sprints.active!.id) }] : []),
        ...sprints.planned.map((s) => ({ key: s.id, sprint: s, kind: "planned" as const, cards: ordered.filter((c) => c.sprint_id === s.id) })),
        { key: BACKLOG, sprint: null, kind: "backlog", cards: ordered.filter((c) => !c.sprint_id || !sprintIds.has(c.sprint_id)) },
      ]
    : [{ key: BACKLOG, sprint: null, kind: "backlog", cards: ordered }];
  const sections: Section[] = [
    ...(show !== "done" ? openSections : []),
    ...(show !== "todo" ? [{ key: CLOSED, sprint: null, kind: "closed" as const, cards: closed }] : []),
  ];
  const sectionOf = (c: BoardCard) => sections.find((s) => s.cards.some((x) => x.id === c.id))?.key ?? BACKLOG;
  const sprintFor = (key: string) => (key === BACKLOG || key === CLOSED ? null : key);

  /** Flytta ärendet till en sprint/backloggen och/eller ny plats i listan. */
  function drop() {
    const card = cards.find((c) => c.id === dragId);
    const t = target;
    setDragId(null);
    setTarget(null);
    if (!card || !t) return;
    const section = sections.find((s) => s.key === t.section);
    if (!section) return;

    // Lägg före det ärende som låg där man släppte – annars sist i sektionen
    const anchor = section.cards.filter(visible).slice(t.index).find((c) => c.id !== card.id);
    const rest = ordered.filter((c) => c.id !== card.id);
    const lastInSection = section.cards.filter((c) => c.id !== card.id).at(-1);
    const at = anchor ? rest.indexOf(anchor) : lastInSection ? rest.indexOf(lastInSection) + 1 : rest.length;
    rest.splice(at, 0, card);

    const changes = rest.map((c, i) => ({ id: c.id, list_order: i + 1 })).filter((ch) => cards.find((c) => c.id === ch.id)?.list_order !== ch.list_order);
    const newSprint = sprintFor(section.key);
    const sprintChanged = sectionOf(card) !== section.key;
    if (!changes.length && !sprintChanged) return;

    const before = cards;
    const orderOf = new Map(changes.map((c) => [c.id, c.list_order]));
    setCards((prev) =>
      prev.map((c) => ({
        ...c,
        ...(orderOf.has(c.id) && { list_order: orderOf.get(c.id)! }),
        ...(c.id === card.id && sprintChanged && { sprint_id: newSprint }),
      })),
    );
    startTransition(async () => {
      const [order, sprint] = await Promise.all([
        reorderTasks(projectId, changes),
        sprintChanged ? setTaskSprint(projectId, card.id, newSprint) : Promise.resolve({}),
      ]);
      const err = order.error ?? (sprint as { error?: string }).error;
      if (err) {
        setCards(before);
        setError(err);
      } else setError(null);
    });
  }

  const moveTargets = usesSprints
    ? [
        ...(sprints.active ? [{ id: sprints.active.id, label: `Aktivt bräde · ${sprints.active.name}`, board: true }] : []),
        ...sprints.planned.map((s) => ({ id: s.id, label: s.name, board: false })),
        { id: null, label: "Backlog", board: false },
      ]
    : [];

  return (
    <>
      <div className="mt-6 mb-3 flex flex-wrap items-center gap-2">
        <TaskSearch value={query} onChange={setQuery} />
        <FilterMenu
          label="Visa"
          allLabel="Visa alla"
          searchPlaceholder="Sök…"
          value={show}
          options={[
            { value: "todo", label: "Att göra" },
            { value: "done", label: "Avslutade" },
          ]}
          onChange={(v) => setShow(v as Show)}
        />
        <FilterMenu
          label="Epic"
          icon={<Layers size={14} className="shrink-0" />}
          allLabel="Alla epics"
          searchPlaceholder="Sök epic…"
          value={epicFilter}
          options={epics.map((e) => ({ value: e.id, label: e.name }))}
          onChange={setEpicFilter}
        />
        <div className="ml-1">
          <PersonFilter people={people} assigned={assigned} value={personFilter} onChange={setPersonFilter} />
        </div>
        {usesSprints && show !== "done" && (
          <span className="ml-auto">
            <NewSprint
              defaultName={`Sprint ${sprintCount + 1}`}
              defaultEnd={suggestedEnd}
              onCreate={(name, end) =>
                startTransition(async () => {
                  const res = await planNextSprint(projectId, name, end);
                  setError(res.error ?? null);
                })
              }
            />
          </span>
        )}
      </div>

      {error && (
        <Notice tone="error" className="mb-2">{error}</Notice>
      )}

      <div className={`space-y-6 transition-opacity ${pending ? "opacity-80" : ""}`}>
        {sections.map((section) => {
          const shown = section.cards.filter(visible);
          const isTarget = target?.section === section.key;
          return (
            <section
              key={section.key}
              aria-label={section.sprint?.name ?? "Backlog"}
              onDragOver={(e) => {
                if (!dragId || section.kind === "closed") return;
                e.preventDefault();
                if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.dropzone) setTarget({ section: section.key, index: shown.length });
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop();
              }}
            >
              <SectionHeader
                section={section}
                total={section.cards.length}
                hours={hoursOf(section.cards)}
                projectId={projectId}
                onDelete={() =>
                  startTransition(async () => {
                    const res = await deletePlannedSprint(projectId, section.key);
                    setError(res.error ?? null);
                  })
                }
              />
              {section.kind === "planned" && <Load cards={section.cards} people={people} />}

              <ul
                data-dropzone="true"
                className={`mt-2 divide-y divide-line overflow-hidden rounded-xl border bg-surface ${
                  isTarget && dragId ? "border-primary" : "border-line"
                } ${section.kind === "planned" ? "border-dashed" : ""}`}
              >
                {shown.length === 0 && (
                  <li data-dropzone="true" className="px-5 py-3 text-sm text-muted">
                    {section.cards.length > 0
                      ? "Inga ärenden matchar filtret."
                      : section.kind === "closed"
                        ? "Inga avslutade ärenden än."
                        : section.kind === "backlog"
                          ? "Backloggen är tom. Skriv ett ärende ovan och tryck Enter."
                          : "Dra hit ärenden från backloggen."}
                  </li>
                )}
                {shown.map((t, i) => (
                  <li
                    key={t.id}
                    onDragOver={(e) => {
                      if (!dragId || section.kind === "closed") return;
                      e.preventDefault();
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setTarget({ section: section.key, index: e.clientY > rect.top + rect.height / 2 ? i + 1 : i });
                    }}
                    className="relative"
                  >
                    {isTarget && target.index === i && <DropLine />}
                    <Row
                      card={t}
                      epic={epics.find((e) => e.id === t.epic_id) ?? null}
                      people={people}
                      open={openId === t.id}
                      draggable={section.kind !== "closed"}
                      dragging={dragId === t.id}
                      onOpen={() => setOpenId(t.id)}
                      onAssign={(assignee_id) => patch(t.id, { assignee_id })}
                      onDragStart={() => setDragId(t.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setTarget(null);
                      }}
                      moveTargets={section.kind === "closed" ? [] : moveTargets.filter((m) => m.id !== sprintFor(section.key))}
                      onMove={(sprintId) => setSprint(t.id, sprintId)}
                    />
                    {isTarget && target.index === shown.length && i === shown.length - 1 && <DropLine bottom />}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {panel && (
        <TaskPanel {...panel} people={people} epics={epics} meId={meId} onCreateEpic={(name, color) => addEpic(projectId, name, color)} />
      )}
    </>
  );
}

function SectionHeader({
  section,
  total,
  hours,
  projectId,
  onDelete,
}: {
  section: Section;
  total: number;
  hours: number;
  projectId: string;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  if (section.kind === "backlog" || section.kind === "closed") {
    return (
      <div className="flex items-baseline gap-2">
        <h2 className="font-medium">
          {section.kind === "closed" ? "Avslutade" : "Backlog"} <span className="font-normal text-muted">({total})</span>
        </h2>
        {hours > 0 && section.kind === "backlog" && <span className="text-xs text-muted">{formatHours(hours)} estimerat</span>}
      </div>
    );
  }
  const s = section.sprint!;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {section.kind === "active" && <span className="size-2 rounded-full bg-leaf-700" aria-hidden />}
      <h2 className="font-medium">
        {s.name} <span className="font-normal text-muted">({total})</span>
      </h2>
      <span className="text-xs text-muted">
        {section.kind === "active" ? "Pågår" : "Kommande"}
        {s.ends_on && ` · slutar ${shortDate(s.ends_on)}`}
        {hours > 0 && ` · ${formatHours(hours)} estimerat`}
      </span>
      <span className="ml-auto flex items-center gap-1">
        {section.kind === "active" ? (
          <Link href={`/braden?projekt=${projectId}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-ink">
            <KanbanSquare size={13} />
            Visa bräde
          </Link>
        ) : confirm ? (
          <span className="flex items-center gap-1 text-xs">
            <span className="text-ink-2">Ta bort? Ärendena går tillbaka till backloggen.</span>
            <button type="button" onClick={onDelete} className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle">
              Ta bort
            </button>
            <button type="button" onClick={() => setConfirm(false)} className="rounded-md px-2 py-1 text-muted hover:bg-subtle hover:text-ink">
              Avbryt
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirm(true)}
            aria-label={`Ta bort ${s.name}`}
            title="Ta bort sprinten"
            className="rounded-md p-1 text-muted hover:bg-subtle hover:text-alert"
          >
            <Trash2 size={14} />
          </button>
        )}
      </span>
    </div>
  );
}

function Row({
  card: t,
  epic,
  people,
  open,
  draggable,
  dragging,
  onOpen,
  onAssign,
  onDragStart,
  onDragEnd,
  moveTargets,
  onMove,
}: {
  card: BoardCard;
  epic: Epic | null;
  people: Person[];
  open: boolean;
  draggable: boolean;
  dragging: boolean;
  onOpen: () => void;
  onAssign: (id: string | null) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  moveTargets: { id: string | null; label: string; board: boolean }[];
  onMove: (sprintId: string | null) => void;
}) {
  const tz = useTimeZone();
  const done = t.status === "done";
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${t.key ?? ""} ${t.title}. Öppna`}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`group flex cursor-pointer items-center gap-3 py-2.5 pl-2 pr-4 transition-colors hover:bg-subtle ${open ? "bg-subtle" : ""} ${
        dragging ? "opacity-40" : ""
      }`}
    >
      {draggable ? (
        <GripVertical size={14} className="shrink-0 cursor-grab text-line-strong opacity-0 group-hover:opacity-100" aria-hidden />
      ) : (
        <span className="w-3.5 shrink-0" />
      )}
      <span className="w-16 shrink-0 text-xs text-muted">{t.key}</span>
      {t.priority !== "medium" && <PriorityIcon priority={t.priority} size={13} />}
      <span className={`min-w-0 flex-1 truncate ${done ? "text-muted line-through" : ""}`}>{t.title}</span>
      {t.subtasks.total > 0 && (
        <span
          className="inline-flex shrink-0 items-center gap-1 text-xs text-muted"
          title={`${t.subtasks.done} av ${t.subtasks.total} deluppgifter klara`}
        >
          <ListTree size={12} />
          {t.subtasks.done}/{t.subtasks.total}
        </span>
      )}
      {epic && (
        <span className="shrink-0 text-[11px]">
          <EpicChip name={epic.name} color={epic.color} />
        </span>
      )}
      {t.estimate_hours != null && <span className="shrink-0 text-xs text-muted">{formatHours(t.estimate_hours)}</span>}
      {t.due_date && (
        <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
          <CalendarDays size={12} />
          {shortDate(t.due_date)}
        </span>
      )}
      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS[t.status].tone}`}>{STATUS[t.status].label}</span>
      {t.assignee_id && t.assignee_seen_at && <SeenIcon label={`Sedd av ${t.assignee_name ?? "tilldelad"} · ${formatSeen(t.assignee_seen_at, tz)}`} />}
      <AssigneeMenu people={people} value={t.assignee_id} onChange={onAssign} />
      {moveTargets.length > 0 && <MoveMenu targets={moveTargets} onMove={onMove} />}
    </div>
  );
}

/** Meny för att flytta ett ärende: till aktivt bräde, en kommande sprint eller backloggen. */
function MoveMenu({ targets, onMove }: { targets: { id: string | null; label: string; board: boolean }[]; onMove: (id: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));
  return (
    <div ref={root} className="relative" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Flytta till sprint"
        title="Flytta till sprint"
        onClick={() => setOpen((o) => !o)}
        className="rounded-md p-1 text-muted opacity-0 hover:bg-surface hover:text-ink focus:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100"
      >
        <ArrowRightLeft size={14} />
      </button>
      {open && (
        <ul role="menu" className="absolute right-0 z-30 mt-1 w-60 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {targets.map((m) => (
            <li key={m.id ?? "backlog"} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onMove(m.id);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
              >
                {m.board ? <KanbanSquare size={14} className="text-primary" /> : <ArrowRightLeft size={14} className="text-muted" />}
                <span className="truncate">{m.board ? "Skicka till aktivt bräde" : `Flytta till ${m.label}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Estimerade timmar per person i en kommande sprint. */
function Load({ cards, people }: { cards: BoardCard[]; people: Person[] }) {
  const byPerson = new Map<string, number>();
  for (const c of cards) byPerson.set(c.assignee_id ?? "none", (byPerson.get(c.assignee_id ?? "none") ?? 0) + (c.estimate_hours ?? 0) + c.subtasks.hours);
  if (byPerson.size === 0) return null;
  return (
    <ul aria-label="Timmar per person" className="mt-2 flex flex-wrap gap-1.5">
      {[...byPerson.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([id, hours]) => {
          const p = people.find((x) => x.id === id);
          const name = p ? (p.full_name ?? p.email) : null;
          return (
            <li key={id} className="flex items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pl-0.5 pr-2.5 text-xs">
              <Avatar name={name} src={p?.avatar_url} />
              <span className="text-ink-2">{name?.split(" ")[0] ?? "Ej tilldelad"}</span>
              <span className="font-medium tabular-nums">{formatHours(hours)}</span>
            </li>
          );
        })}
    </ul>
  );
}

function NewSprint({ defaultName, defaultEnd, onCreate }: { defaultName: string; defaultEnd: string; onCreate: (name: string, end: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLFormElement>(null);
  useClickOutside(root, open, () => setOpen(false));
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Plus size={14} />
        Ny sprint
      </button>
    );
  }
  return (
    <form
      ref={root}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        onCreate(String(f.get("name") ?? ""), String(f.get("end") ?? "") || null);
        setOpen(false);
      }}
      className="flex items-center gap-2 rounded-lg border border-line bg-surface p-1.5"
    >
      <input
        name="name"
        autoFocus
        defaultValue={defaultName}
        required
        aria-label="Sprintens namn"
        className="w-32 rounded-md border border-line px-2 py-1 text-sm outline-none focus:border-primary"
      />
      <input
        name="end"
        type="date"
        defaultValue={defaultEnd}
        aria-label="Slutar"
        className="rounded-md border border-line px-2 py-1 text-sm text-ink-2 outline-none focus:border-primary"
      />
      <button type="submit" aria-label="Skapa sprint" className="grid size-7 place-items-center rounded-md bg-primary text-white hover:bg-primary-hover">
        <Check size={14} />
      </button>
    </form>
  );
}

function DropLine({ bottom = false }: { bottom?: boolean }) {
  return <div className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-primary ${bottom ? "bottom-0" : "top-0"}`} aria-hidden />;
}
