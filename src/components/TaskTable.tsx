"use client";

import { useRef, useState } from "react";
import { CalendarDays, Check, ListTree, MessageSquare } from "lucide-react";
import { AssigneeMenu } from "@/components/AssigneeMenu";
import { EpicMenu } from "@/components/EpicMenu";
import { hoursText, parseHours } from "@/components/HoursField";
import { SeenIcon, formatSeen } from "@/components/Seen";
import { AiBadge, AiEstimateMark, PriorityMenu, useClickOutside } from "@/components/TaskBits";
import { TASK_STATUS } from "@/components/TaskChip";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { taskAhead } from "@/lib/ahead";
import type { TaskPatch } from "@/lib/actions/tasks";
import { read } from "@/lib/read";
import type { EpicColor } from "@/lib/epicColors";
import { formatHours } from "@/lib/format";
import type { BoardCard, Epic, Person, StatusColumn } from "@/lib/types";
import { dateLocale, type Locale } from "@/lib/i18n";
import { useLocale, useT } from "@/components/LocaleProvider";

/** Allt som behövs för att ändra ett ärende direkt i listan (kommer från `useTaskCards`). */
export type TaskEditing = {
  people: Person[];
  epics: Epic[];
  patch: (cardId: string, change: TaskPatch) => Promise<unknown>;
  move: (cardId: string, column: StatusColumn) => Promise<unknown>;
  addEpic: (projectId: string, name: string, color?: EpicColor) => Promise<Epic | null>;
};

/** Gemensamma kolumnbredder för alla ärendelistor (Mitt arbete, projektets ärenden, brädets tabell). */
export const TASK_COL = {
  key: "hidden w-20 shrink-0 sm:block",
  epic: "hidden w-28 shrink-0 lg:block",
  estimate: "hidden w-14 shrink-0 md:block",
  prio: "hidden w-10 shrink-0 md:block",
  due: "hidden w-20 shrink-0 2xl:block",
  status: "w-auto shrink-0 sm:w-24",
  person: "w-auto shrink-0 sm:w-14",
} as const;

const STATUS = TASK_STATUS;

const shortDate = (d: string, locale: Locale) => new Date(d + "T00:00").toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" });

/** Rubrikrad med samma kolumner som raderna. `lead` ger plats för dra-handtag, `trail` för en meny sist. */
export function TaskColumnsHeader({ lead = false, trail = false, hideKey = false }: { lead?: boolean; trail?: boolean; hideKey?: boolean }) {
  const tr = useT();
  const h = "text-xs font-medium text-muted";
  return (
    <div aria-hidden className={`hidden items-center gap-3 rounded-t-xl sm:flex border-b border-line bg-subtle/50 py-2 pr-4 ${lead ? "pl-2" : "pl-5"}`}>
      {lead && <span className="w-3.5 shrink-0" />}
      {!hideKey && <span className={`${TASK_COL.key} ${h}`}>{tr("Nyckel")}</span>}
      <span className={`min-w-0 flex-1 ${h}`}>{tr("Ärende")}</span>
      <span className={`${TASK_COL.epic} ${h}`}>{tr("Epic")}</span>
      <span className={`${TASK_COL.estimate} ${h} text-right`}>{tr("Estimat")}</span>
      <span className={`${TASK_COL.prio} ${h}`}>{tr("Prio")}</span>
      <span className={`${TASK_COL.due} ${h}`}>{tr("Förfaller")}</span>
      <span className={`${TASK_COL.status} ${h}`}>{tr("Status")}</span>
      <span className={`${TASK_COL.person} ${h}`} />
      {trail && <span className="w-6 shrink-0" />}
    </div>
  );
}

/** Behållare för en lista med ärenderader. Ingen overflow-hidden – annars klipps rullgardinerna. */
export function TaskList({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${className}`}>{children}</ul>;
}

/** Cell som går att redigera: klick och tangenter ska inte öppna ärendet eller starta en dragning. */
function Cell({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span
      className={className}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children}
    </span>
  );
}

// Kolumnerna hämtas en gång per projekt och återanvänds av alla rader
const columnCache = new Map<string, Promise<StatusColumn[]>>();
export const loadColumns = (projectId: string) => {
  let p = columnCache.get(projectId);
  if (!p) {
    p = read("getProjectColumns", projectId).catch(() => {
      columnCache.delete(projectId);
      return [];
    });
    columnCache.set(projectId, p);
    // Kort minne: ändras kolumnerna i projektets inställningar ska menyerna följa med utan omladdning
    setTimeout(() => columnCache.delete(projectId), 60_000);
  }
  return p;
};

/** Status som liten tagg. Klick visar projektets kolumner; ett val flyttar ärendet dit. */
export function StatusCell({ card, onMove }: { card: BoardCard; onMove: (column: StatusColumn) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [columns, setColumns] = useState<StatusColumn[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));
  const current = columns?.find((c) => c.id === card.board_column_id);
  const tone = STATUS[current?.task_status ?? card.status];
  const label = current?.name ?? tr(STATUS[card.status].label);

  const toggle = () => {
    if (!open && !columns) loadColumns(card.project_id).then(setColumns);
    setOpen((o) => !o);
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        draggable={false}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={tr("Status: {name}. Byt status", { name: label })}
        onClick={toggle}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-1.5 py-1 text-xs font-medium sm:px-2.5 sm:py-0.5 transition-shadow hover:shadow-sm hover:ring-2 hover:ring-primary-200 ${tone.tag}`}
      >
        <span className={`size-2 shrink-0 rounded-full ${tone.dot}`} aria-hidden />
        <span className="hidden truncate sm:inline">{label}</span>
      </button>
      {open && (
        <ul role="listbox" aria-label={tr("Välj status")} className="absolute right-0 z-30 mt-1 w-52 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {!columns && <li className="px-2 py-1.5 text-sm text-muted">{tr("Hämtar…")}</li>}
          {columns?.length === 0 && <li className="px-2 py-1.5 text-sm text-muted">{tr("Inga kolumner")}</li>}
          {columns?.map((c) => {
            const t = STATUS[c.task_status ?? "todo"];
            return (
              <li key={c.id} role="option" aria-selected={c.id === card.board_column_id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (c.id !== card.board_column_id) onMove(c);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
                >
                  <span className={`size-2 shrink-0 rounded-full ${t.dot}`} aria-hidden />
                  <span className="flex-1 truncate">{c.name}</span>
                  {c.id === card.board_column_id && <Check size={14} className="text-primary" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Estimatet som text; klick gör det till ett fält (Enter eller klick utanför sparar, Esc avbryter). */
function EstimateCell({ value, byAi, onChange }: { value: number | null; byAi?: boolean; onChange: (hours: number | null) => void }) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const cancelled = useRef(false);

  if (!editing) {
    return (
      <button
        type="button"
        draggable={false}
        aria-label={value != null ? tr("Estimat: {hours}. Ändra", { hours: formatHours(value) }) : tr("Inget estimat. Ange estimat")}
        onClick={() => {
          cancelled.current = false;
          setText(value != null ? hoursText(value) : "");
          setEditing(true);
        }}
        className="w-full rounded-md px-1.5 py-1 text-right text-xs tabular-nums text-muted transition-colors hover:bg-line hover:text-ink"
      >
        {value != null ? (
          <span className="inline-flex items-center gap-1">
            {byAi && <AiEstimateMark />}
            {formatHours(value)}
          </span>
        ) : (
          <span className="text-line-strong">–</span>
        )}
      </button>
    );
  }

  const commit = () => {
    setEditing(false);
    if (cancelled.current) return;
    if (text.trim() === "") return value != null ? onChange(null) : undefined;
    const h = parseHours(text);
    if (h == null || h < 0) return;
    if (h !== value) onChange(h);
  };

  return (
    <input
      autoFocus
      value={text}
      inputMode="decimal"
      aria-label={tr("Estimat i timmar")}
      placeholder="1,5"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className="w-full rounded-md border border-primary bg-surface px-1.5 py-1 text-right text-xs tabular-nums outline-none"
    />
  );
}

/**
 * En ärenderad, samma överallt. Status, epic, estimat, prio och tilldelad ändras direkt i raden;
 * klick på resten öppnar ärendet. `lead` och `trail` ger plats för t.ex. dra-handtag och egen meny.
 */
export function TaskRow({
  card: t,
  editing,
  open,
  onOpen,
  onContextMenu,
  hideKey = false,
  lead,
  trail,
  drag,
  selected = false,
  onSelect,
}: {
  /** Markerad tillsammans med andra (Cmd/Ctrl- eller Skift-klick) */
  selected?: boolean;
  /** Finns = raden går att markera. range = Skift-klick (allt mellan förra och den här) */
  onSelect?: (range: boolean) => void;
  card: BoardCard & { project_name?: string };
  editing: TaskEditing;
  open: boolean;
  onOpen: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  /** Dölj ärendenyckeln (på brädet, där den bara upprepar kundens projektkod) */
  hideKey?: boolean;
  lead?: React.ReactNode;
  trail?: React.ReactNode;
  drag?: { draggable: boolean; dragging: boolean; onDragStart: () => void; onDragEnd: () => void };
}) {
  const tz = useTimeZone();
  const locale = useLocale();
  const tr = useT();
  const done = t.status === "done";
  const { people, epics, patch, move, addEpic } = editing;
  return (
    <div
      role="button"
      tabIndex={0}
      data-task-nav
      {...taskAhead.hover(t.id)}
      aria-label={`${t.key ?? ""} ${t.title}. ${tr("Öppna")}`}
      data-selected={selected || undefined}
      onMouseDown={(e) => {
        if (onSelect && e.shiftKey) e.preventDefault(); // annars markerar webbläsaren texten mellan raderna
      }}
      onClick={(e) => {
        if (onSelect && (e.metaKey || e.ctrlKey || e.shiftKey)) {
          e.preventDefault();
          onSelect(e.shiftKey);
        } else onOpen();
      }}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      draggable={drag?.draggable}
      data-drag-id={t.id}
      onDragStart={(e) => {
        if (!drag) return;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.id);
        drag.onDragStart();
      }}
      onDragEnd={drag?.onDragEnd}
      className={`group flex cursor-pointer items-center gap-2.5 !rounded-none py-2.5 pr-3 transition-colors [li:last-child>&]:!rounded-b-[11px] hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none sm:gap-3 sm:py-2 sm:pr-4 ${lead ? "pl-2" : "pl-4 sm:pl-5"} ${
        selected ? "bg-primary-soft/60 shadow-[inset_3px_0_0_var(--color-primary)] hover:bg-primary-soft/80" : open ? "bg-subtle" : ""
      } ${drag?.dragging ? "opacity-40" : ""}`}
    >
      {lead}
      {!hideKey && (
        <span className={TASK_COL.key}>
          {t.key && <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{t.key}</span>}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-nowrap">
        {/* Mobil: nyckeln står ovanför titeln i stället för i en egen kolumn */}
        {t.key && !hideKey && <span className="w-full text-[11px] font-medium text-primary sm:hidden">{t.key}</span>}
        <span className={`min-w-0 line-clamp-2 text-[15px] sm:truncate ${done ? "text-muted line-through" : ""}`}>{t.title}</span>
        {t.ai_generated && <AiBadge />}
        {t.subtasks.total > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted" title={tr("{done} av {total} deluppgifter klara", { done: t.subtasks.done, total: t.subtasks.total })}>
            <ListTree size={12} />
            {t.subtasks.done}/{t.subtasks.total}
          </span>
        )}
        {(t.comment_count ?? 0) > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
            <MessageSquare size={12} aria-hidden />
            {t.comment_count}
            <span className="sr-only"> {tr("kommentarer")}</span>
          </span>
        )}
      </span>
      <Cell className={TASK_COL.epic}>
        <EpicMenu compact epics={epics.filter((e) => e.project_id === t.project_id)} value={t.epic_id} onChange={(epic_id) => patch(t.id, { epic_id })} onCreate={(name, color) => addEpic(t.project_id, name, color)} />
      </Cell>
      <Cell className={TASK_COL.estimate}>
        <EstimateCell value={t.estimate_hours} byAi={t.estimate_by_ai} onChange={(estimate_hours) => patch(t.id, { estimate_hours })} />
      </Cell>
      <Cell className={TASK_COL.prio}>
        <PriorityMenu compact value={t.priority} onChange={(priority) => patch(t.id, { priority })} />
      </Cell>
      <span className={`${TASK_COL.due} text-xs text-muted`}>
        {t.due_date && (
          <span className="inline-flex items-center gap-1">
            <CalendarDays size={12} />
            {shortDate(t.due_date, locale)}
          </span>
        )}
      </span>
      <Cell className={TASK_COL.status}>
        <StatusCell card={t} onMove={(column) => move(t.id, column)} />
      </Cell>
      <span className={`${TASK_COL.person} flex items-center justify-end gap-2`}>
        {t.assignee_id && t.assignee_seen_at && <SeenIcon label={`${tr("Sedd av {names}", { names: t.assignee_name ?? tr("tilldelad") })} · ${formatSeen(t.assignee_seen_at, tz, locale)}`} />}
        <AssigneeMenu people={people} value={t.assignee_id} onChange={(assignee_id) => patch(t.id, { assignee_id })} size="md" />
      </span>
      {trail}
    </div>
  );
}

