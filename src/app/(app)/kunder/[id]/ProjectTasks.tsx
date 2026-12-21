"use client";

import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { useCallback, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, CircleDot, FileBarChart, GripVertical, KanbanSquare, Layers, Plus, Trash2, UserRound } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { FilterMenu } from "@/components/FilterMenu";
import { PersonFilter, TaskSearch, matchesSearch } from "@/components/PersonFilter";
import { TaskPanel } from "@/components/LazyPanels";
import { useClickOutside } from "@/components/TaskBits";
import { TaskColumnsHeader, TaskRow, loadColumns } from "@/components/TaskTable";
import { SelectionBar, SelectionMenu } from "@/components/SelectionBar";
import { showUndo } from "@/lib/undo";
import { deletePlannedSprint, planNextSprint, setTaskBacklog, setTaskSprint, updatePlannedSprint } from "@/lib/actions/projectExtras";
import { reorderTasks } from "@/lib/actions/tasks";
import type { ProjectSprints } from "@/lib/data/projectExtras";
import { formatHours } from "@/lib/format";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import { useLiveTasks } from "@/lib/hooks/useLiveTasks";
import type { BoardCard, Epic, Person, Sprint, StatusColumn } from "@/lib/types";
import { Notice } from "@/components/Notice";
import { NewTask } from "./NewTask";
import { SprintReportDialog } from "@/components/SprintReport";

const BACKLOG = "backlog";
const CLOSED = "closed";
/** Löpande kunder: ärenden på brädet (allt som inte ligger i backloggen) */
const BOARD = "board";

type Show = "" | "todo" | "done";
const number = (c: BoardCard) => Number(c.key?.split("-").pop()) || 0;
const byOrder = (a: BoardCard, b: BoardCard) => (a.list_order ?? 1e9) - (b.list_order ?? 1e9) || number(a) - number(b);
const shortDate = (d: string, locale: string) => new Date(d + "T00:00").toLocaleDateString(locale, { day: "numeric", month: "short" });
const hoursOf = (list: BoardCard[]) => list.reduce((s, c) => s + (c.estimate_hours ?? 0) + c.subtasks.hours, 0);

type Section = { key: string; sprint: Sprint | null; kind: "active" | "planned" | "board" | "backlog" | "closed"; cards: BoardCard[] };

/**
 * Projektets ärenden som backlog (som i Jira): pågående sprint, kommande sprintar och backloggen.
 * Dra ärenden upp och ner för att ändra ordning, eller in i en sprint för att planera.
 * Avslutade ärenden visas under en egen flik (mode "avslutade").
 */
export function ProjectTasks({
  projectId,
  mode,
  meId,
  cards: serverCards,
  epics: serverEpics,
  people,
  sprints,
  workMode,
  sprintCount,
  canManageSprint = true,
}: {
  projectId: string;
  /** backlog = ärenden att göra (med sprintar), avslutade = klara ärenden */
  mode: "backlog" | "avslutade";
  meId: string | null;
  cards: BoardCard[];
  epics: Epic[];
  people: Person[];
  sprints: ProjectSprints;
  workMode: "sprint" | "continuous";
  sprintCount: number;
  /** Kunder kan se sprintar men inte skapa nya */
  canManageSprint?: boolean;
}) {
  const { cards, setCards, epics, patch, move, setSprint, setBacklog, addEpic, error, setError, setOpenId, panel } = useTaskCards(serverCards, serverEpics, people);
  const tr = useT();
  const show: Show = mode === "avslutade" ? "done" : "todo";
  const [query, setQuery] = useState("");
  const [epicFilter, setEpicFilter] = useState("");
  const [personFilter, setPersonFilter] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<{ section: string; index: number } | null>(null);
  const [pending, startTransition] = useTransition();
  // Sprintrapport som visas (stängda sprintar under Avslutade)
  const [reportId, setReportId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const clearSelected = useCallback(() => setSelected(new Set()), []);
  const [columns, setColumns] = useState<StatusColumn[] | null>(null);
  // Ändringar som andra gör syns direkt (pausas medan du drar ett ärende)
  useLiveTasks(projectId, dragId != null);
  const openId = panel?.card.id ?? null;
  const editing = { people, epics, patch, move, addEpic };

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
    : [
        // Löpande: ett ärende ligger antingen på brädet eller i backloggen
        { key: BOARD, sprint: null, kind: "board", cards: ordered.filter((c) => !c.in_backlog) },
        { key: BACKLOG, sprint: null, kind: "backlog", cards: ordered.filter((c) => c.in_backlog) },
      ];
  const sections: Section[] = [
    ...(show !== "done" ? openSections : []),
    ...(show !== "todo" ? [{ key: CLOSED, sprint: null, kind: "closed" as const, cards: closed }] : []),
  ];
  const sectionOf = (c: BoardCard) => sections.find((s) => s.cards.some((x) => x.id === c.id))?.key ?? BACKLOG;
  const sprintFor = (key: string) => (key === BACKLOG || key === CLOSED ? null : key);
  /** Flyttar till en sektion: sprint (sprintkunder) eller bräde/backlog (löpande). */
  const moveTo = (cardId: string, target: string | null) =>
    usesSprints ? setSprint(cardId, target) : setBacklog(cardId, target !== BOARD);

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
        ...(c.id === card.id && sprintChanged && (usesSprints ? { sprint_id: newSprint } : { in_backlog: section.key !== BOARD })),
      })),
    );
    startTransition(async () => {
      const [order, sprint] = await Promise.all([
        reorderTasks(projectId, changes),
        !sprintChanged
          ? Promise.resolve({})
          : usesSprints
            ? setTaskSprint(projectId, card.id, newSprint)
            : setTaskBacklog(projectId, card.id, section.key !== BOARD),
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
        ...(sprints.active ? [{ id: sprints.active.id, label: `${tr("Aktivt bräde")} · ${sprints.active.name}`, board: true }] : []),
        ...sprints.planned.map((s) => ({ id: s.id, label: s.name, board: false })),
        { id: null, label: tr("Backlog"), board: false },
      ]
    : [
        { id: BOARD, label: tr("Brädet"), board: true },
        { id: null, label: tr("Backlog"), board: false },
      ];

  // ---------- Markera flera (Cmd/Ctrl- eller Skift-klick) och ändra alla på en gång ----------
  const visibleIds = sections.flatMap((s) => s.cards.filter(visible).map((c) => c.id));
  const picked = cards.filter((c) => selected.has(c.id));
  const select = (id: string, range: boolean) => {
    const from = range && anchor.current ? visibleIds.indexOf(anchor.current) : -1;
    const to = visibleIds.indexOf(id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (from !== -1 && to !== -1) visibleIds.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((x) => next.add(x));
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchor.current = id;
  };
  const many = (n: number) => tr("{n} ärenden ändrade", { n });
  const bulkMove = (targetId: string | null) => {
    const before = picked.map((c) => ({ id: c.id, sprint_id: c.sprint_id, in_backlog: c.in_backlog ?? false }));
    const go = (id: string, sprintId: string | null, inBacklog: boolean) => (usesSprints ? setSprint(id, sprintId, true) : setBacklog(id, inBacklog, true));
    void Promise.all(before.map((b) => go(b.id, targetId, targetId !== BOARD))).then(() =>
      showUndo(many(before.length), () => void Promise.all(before.map((b) => go(b.id, b.sprint_id, b.in_backlog)))),
    );
    clearSelected();
  };
  const bulkAssign = (assigneeId: string | null) => {
    const before = picked.map((c) => ({ id: c.id, assignee_id: c.assignee_id }));
    void Promise.all(before.map((b) => patch(b.id, { assignee_id: assigneeId }))).then(() =>
      showUndo(many(before.length), () => void Promise.all(before.map((b) => patch(b.id, { assignee_id: b.assignee_id })))),
    );
    clearSelected();
  };
  const bulkStatus = (columnId: string) => {
    const column = columns?.find((c) => c.id === columnId);
    if (!column || !columns) return;
    const before = picked.map((c) => ({ id: c.id, column: columns.find((x) => x.id === c.board_column_id) }));
    void Promise.all(before.map((b) => move(b.id, column, true))).then(() =>
      showUndo(many(before.length), () => void Promise.all(before.map((b) => (b.column ? move(b.id, b.column, true) : null)))),
    );
    clearSelected();
  };

  return (
    <>
      {picked.length > 0 && (
        <SelectionBar count={picked.length} onClear={clearSelected}>
          {picked.every((c) => c.status !== "done") && (
            <SelectionMenu label={tr("Flytta")} icon={<ArrowRightLeft size={14} aria-hidden />} items={moveTargets.map((m) => ({ id: m.id, label: m.label }))} onPick={bulkMove} />
          )}
          <SelectionMenu
            label={tr("Tilldela")}
            icon={<UserRound size={14} aria-hidden />}
            items={[...people.map((p) => ({ id: p.id as string | null, label: p.full_name ?? p.email ?? "" })), { id: null, label: tr("Ingen") }]}
            onPick={bulkAssign}
          />
          <SelectionMenu
            label={tr("Status")}
            icon={<CircleDot size={14} aria-hidden />}
            items={columns?.map((c) => ({ id: c.id, label: tr(c.name) })) ?? null}
            onOpen={() => {
              if (!columns) void loadColumns(projectId).then(setColumns);
            }}
            onPick={bulkStatus}
          />
        </SelectionBar>
      )}
      {show === "done" && usesSprints && sprints.closed.length > 0 && (
        <div role="group" aria-label={tr("Sprintrapporter")} className="mb-5 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-muted">{tr("Sprintrapporter")}</span>
          {sprints.closed.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setReportId(s.id)}
              className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs text-ink-2 hover:border-line-strong hover:text-ink"
            >
              <FileBarChart size={12} aria-hidden />
              {s.name}
            </button>
          ))}
        </div>
      )}
      {reportId && <SprintReportDialog sprintId={reportId} onClose={() => setReportId(null)} />}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <TaskSearch value={query} onChange={setQuery} />
        <FilterMenu
          label={tr("Epic")}
          icon={<Layers size={14} className="shrink-0" />}
          allLabel={tr("Alla epics")}
          emptyLabel={tr("Epic")}
          searchPlaceholder={tr("Sök epic…")}
          value={epicFilter}
          options={epics.map((e) => ({ value: e.id, label: e.name }))}
          onChange={setEpicFilter}
        />
        <div className="ml-1">
          <PersonFilter people={people} assigned={assigned} value={personFilter} onChange={setPersonFilter} />
        </div>
        {usesSprints && show !== "done" && canManageSprint && (
          <NewSprint
            disabled={pending}
            onCreate={() =>
              startTransition(async () => {
                const res = await planNextSprint(projectId, `Sprint ${sprintCount + 1}`, null);
                setError(res.error ?? null);
              })
            }
          />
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
              aria-label={section.sprint?.name ?? (section.kind === "board" ? tr("Brädet") : tr("Backlog"))}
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
              {section.kind === "backlog" && (
                <div className="mt-2">
                  <NewTask projectId={projectId} people={people} meId={meId} inBacklog={!usesSprints} />
                </div>
              )}

              {/* En tom backlog visar ingen ruta – bara medan man drar, så att det syns var man kan släppa */}
              {!(section.kind === "backlog" && section.cards.length === 0 && !dragId) && (
              <ul
                data-dropzone="true"
                className={`mt-2 divide-y divide-line rounded-xl border bg-surface ${
                  isTarget && dragId ? "border-primary" : "border-line"
                } ${section.kind === "planned" ? "border-dashed" : ""}`}
              >
                {shown.length > 0 && <li className="list-none"><TaskColumnsHeader lead trail={section.kind !== "closed" && moveTargets.some((m) => m.id !== sprintFor(section.key))} /></li>}
                {shown.length === 0 && (
                  <li data-dropzone="true" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3 text-sm text-muted">
                    {section.cards.length > 0 && (
                      <>
                        {tr("Inga ärenden matchar filtret.")}
                        <button
                          type="button"
                          onClick={() => {
                            setQuery("");
                            setEpicFilter("");
                            setPersonFilter(new Set());
                          }}
                          className="inline-flex h-[30px] items-center rounded-md border border-line bg-surface px-2.5 text-sm font-medium text-ink hover:bg-subtle"
                        >
                          {tr("Rensa filter")}
                        </button>
                      </>
                    )}
                    {section.cards.length > 0
                      ? null
                      : section.kind === "closed"
                        ? tr("Inga avslutade ärenden än.")
                        : section.kind === "backlog"
                          ? tr("Släpp här")
                          : tr("Dra hit ärenden från backloggen.")}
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
                    className="relative last:rounded-b-xl"
                  >
                    {isTarget && target.index === i && <DropLine />}
                    <TaskRow
                      card={t}
                      editing={editing}
                      open={openId === t.id}
                      onOpen={() => setOpenId(t.id)}
                      selected={selected.has(t.id)}
                      onSelect={(range) => select(t.id, range)}
                      lead={
                        section.kind !== "closed" ? (
                          <GripVertical size={14} className="shrink-0 text-line-strong opacity-0 group-hover:opacity-100" aria-hidden />
                        ) : (
                          <span className="w-3.5 shrink-0" />
                        )
                      }
                      drag={{
                        draggable: section.kind !== "closed",
                        dragging: dragId === t.id,
                        onDragStart: () => setDragId(t.id),
                        onDragEnd: () => {
                          setDragId(null);
                          setTarget(null);
                        },
                      }}
                      trail={(() => {
                        const targets = section.kind === "closed" ? [] : moveTargets.filter((m) => m.id !== sprintFor(section.key));
                        return targets.length > 0 ? <MoveMenu targets={targets} onMove={(target) => moveTo(t.id, target)} /> : null;
                      })()}
                    />
                    {isTarget && target.index === shown.length && i === shown.length - 1 && <DropLine />}
                  </li>
                ))}
              </ul>
              )}
            </section>
          );
        })}
      </div>

      {panel && (
        <TaskPanel {...panel} people={people} epics={epics} meId={meId} canLogTime={canManageSprint} supportEditable={canManageSprint} onCreateEpic={(name, color) => addEpic(projectId, name, color)} />
      )}
    </>
  );
}

function SectionHeader({
  section,
  total,
  hours,
  onDelete,
}: {
  section: Section;
  total: number;
  hours: number;
  projectId: string;
  onDelete: () => void;
}) {
  const tr = useT();
  const locale = useLocale();
  if (section.kind === "board" || section.kind === "backlog" || section.kind === "closed") {
    return (
      <div className="flex items-baseline gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          {section.kind === "board" && <span className="size-2 rounded-full bg-leaf-700" aria-hidden />}
          {section.kind === "closed" ? tr("Avslutade") : section.kind === "board" ? tr("Brädet") : tr("Backlog")}{" "}
          <span className="font-normal text-muted">({total})</span>
        </h2>
        {hours > 0 && section.kind !== "closed" && <span className="ml-auto text-xs text-muted">{tr("{hours} estimerat", { hours: formatHours(hours) })}</span>}
      </div>
    );
  }
  const s = section.sprint!;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {section.kind === "active" && <span className="size-2 rounded-full bg-leaf-700" aria-hidden />}
      {section.kind === "planned" ? (
        <SprintName sprint={s} total={total} />
      ) : (
        <h2 className="font-medium">
          {s.name} <span className="font-normal text-muted">({total})</span>
        </h2>
      )}
      <span className="text-xs text-muted">
        {section.kind === "active" ? tr("Pågår") : tr("Kommande")}
        {s.ends_on && ` · ${tr("slutar {date}", { date: shortDate(s.ends_on, dateLocale(locale)) })}`}
        {hours > 0 && ` · ${tr("{hours} estimerat", { hours: formatHours(hours) })}`}
      </span>
      <span className="ml-auto flex items-center gap-1">
        {section.kind !== "active" && (
          <button
            type="button"
            onClick={onDelete}
            aria-label={tr("Ta bort {name}", { name: s.name })}
            title={tr("Ta bort sprinten")}
            className="rounded-md p-1 text-muted hover:bg-subtle hover:text-alert"
          >
            <Trash2 size={14} />
          </button>
        )}
      </span>
    </div>
  );
}

/** Namnet på en kommande sprint – klicka för att byta namn, Enter eller klick utanför sparar. */
function SprintName({ sprint, total }: { sprint: Sprint; total: number }) {
  const router = useRouter();
  const tr = useT();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(sprint.name);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setEditing(false);
    const next = name.trim();
    if (!next || next === sprint.name) return setName(sprint.name);
    const res = await updatePlannedSprint(sprint.id, { name: next });
    if (res.error) {
      setError(res.error);
      return setName(sprint.name);
    }
    setError(null);
    router.refresh();
  }

  return (
    <h2 className="font-medium">
      {editing ? (
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setName(sprint.name);
              setEditing(false);
            }
          }}
          aria-label={tr("Sprintens namn")}
          className="w-48 rounded-md border border-line px-2 py-0.5 text-sm font-medium outline-none focus:border-primary"
        />
      ) : (
        <button type="button" onClick={() => setEditing(true)} title={tr("Byt namn")} className="-mx-1 rounded-md px-1 hover:bg-subtle">
          {sprint.name}
        </button>
      )}{" "}
      <span className="font-normal text-muted">({total})</span>
      {error && <span role="alert" className="ml-2 text-xs font-normal text-alert">{error}</span>}
    </h2>
  );
}

/** Meny för att flytta ett ärende: till aktivt bräde, en kommande sprint eller backloggen. */
function MoveMenu({ targets, onMove }: { targets: { id: string | null; label: string; board: boolean }[]; onMove: (id: string | null) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));
  return (
    <div ref={root} className="relative" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tr("Flytta till sprint")}
        title={tr("Flytta till sprint")}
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
                <span className="truncate">{m.board ? tr("Skicka till aktivt bräde") : tr("Flytta till {name}", { name: m.label })}</span>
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
  const tr = useT();
  const byPerson = new Map<string, number>();
  for (const c of cards) byPerson.set(c.assignee_id ?? "none", (byPerson.get(c.assignee_id ?? "none") ?? 0) + (c.estimate_hours ?? 0) + c.subtasks.hours);
  if (byPerson.size === 0) return null;
  return (
    <ul aria-label={tr("Timmar per person")} className="mt-2 flex flex-wrap gap-1.5">
      {[...byPerson.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([id, hours]) => {
          const p = people.find((x) => x.id === id);
          const name = p ? (p.full_name ?? p.email) : null;
          return (
            <li key={id} className="flex items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pl-0.5 pr-2.5 text-xs">
              <Avatar name={name} src={p?.avatar_url} />
              <span className="text-ink-2">{name?.split(" ")[0] ?? tr("Ej tilldelad")}</span>
              <span className="font-medium tabular-nums">{formatHours(hours)}</span>
            </li>
          );
        })}
    </ul>
  );
}

function NewSprint({ onCreate, disabled }: { onCreate: () => void; disabled: boolean }) {
  const tr = useT();
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onCreate}
      className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-2 transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
    >
      <Plus size={14} className="shrink-0" aria-hidden />
      {tr("Ny sprint")}
    </button>
  );
}

/** Luckan där raden hamnar: raderna runt om makar på sig (.drop-gap i globals.css). */
function DropLine() {
  return <div className="drop-gap drop-gap-row" aria-hidden />;
}
