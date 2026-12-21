"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleDot,
  ExternalLink,
  Flag,
  Link2,
  ListChecks,
  UserCheck,
  UserRound,
} from "lucide-react";
import {
  PRIORITY_LABEL,
  PriorityIcon,
  useClickOutside,
} from "@/components/TaskBits";
import { useT } from "@/components/LocaleProvider";
import type { BoardCard, Person, Priority } from "@/lib/types";

/** Ett eget val i menyn (t.ex. Skicka till backlog). Med `sub` öppnas en undermeny i stället. */
export type TaskMenuAction = {
  label: string;
  icon?: React.ReactNode;
  onPick?: () => void;
  sub?: { label: string; onPick: () => void }[];
};

const PRIORITIES: Priority[] = ["high", "medium", "low"];
const ITEM =
  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none";

/**
 * Högerklicksmenyn för ett ärende – samma överallt där ärenden listas. Undermenyerna (Tilldela, Status, Prioritet) öppnas
 * i samma ruta med en Tillbaka-rad, så att menyn aldrig hamnar utanför skärmen.
 */
export function TaskMenu({
  x,
  y,
  card,
  people,
  meId,
  statusNames,
  onLoadStatuses,
  onClose,
  onOpen,
  selected,
  onToggleSelect,
  onAssign,
  onStatus,
  onPriority,
  extra = [],
}: {
  x: number;
  y: number;
  card: BoardCard;
  people: Person[];
  meId?: string | null;
  /** null = hämtas fortfarande */
  statusNames: string[] | null;
  onLoadStatuses: () => void;
  onClose: () => void;
  onOpen?: () => void;
  selected?: boolean;
  onToggleSelect?: () => void;
  onAssign: (personId: string | null) => void;
  onStatus: (name: string) => void;
  onPriority: (priority: Priority) => void;
  extra?: TaskMenuAction[];
}) {
  const tr = useT();
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<
    "root" | "assign" | "status" | "priority" | number
  >("root");
  const [copied, setCopied] = useState(false);
  // "Kopierad" visas en kort stund, sedan stängs menyn. Rensas om menyn hinner stängas på annat sätt.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(onClose, 650);
    return () => clearTimeout(timer);
  }, [copied, onClose]);
  useClickOutside(root, true, onClose);

  // Håll menyn inom fönstret, även när en undermeny är längre än huvudmenyn
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    el.style.left = `${Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [x, y, view, statusNames]);

  // Fokus på första valet i varje vy; när menyn stängs: tillbaka till raden man kom från
  const [opener] = useState(() =>
    typeof document === "undefined"
      ? null
      : (document.activeElement as HTMLElement | null),
  );
  useEffect(() => {
    root.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus({ preventScroll: true });
  }, [view]);
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        const now = document.activeElement;
        if (opener?.isConnected && (!now || now === document.body))
          opener.focus({ preventScroll: true });
      });
    },
    [opener],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft" && view !== "root") {
      e.preventDefault();
      return setView("root");
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [
      ...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        []),
    ];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[
      (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
    ]?.focus();
  };

  const pick = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const sub = (
    label: string,
    icon: React.ReactNode,
    to: typeof view,
    onEnter?: () => void,
  ) => (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      className={ITEM}
      onClick={() => {
        onEnter?.();
        setView(to);
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight") return;
        e.preventDefault();
        onEnter?.();
        setView(to);
      }}
    >
      <span className="text-muted">{icon}</span>
      <span className="flex-1">{label}</span>
      <ChevronRight size={14} className="text-muted" aria-hidden />
    </button>
  );
  const back = (label: string) => (
    <button
      type="button"
      role="menuitem"
      className={`${ITEM} mb-1 border-b border-line pb-2 font-medium`}
      onClick={() => setView("root")}
    >
      <ArrowLeft size={14} className="text-muted" aria-hidden />
      {label}
    </button>
  );
  const option = (
    key: string,
    label: React.ReactNode,
    active: boolean,
    onPick: () => void,
  ) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      className={ITEM}
      onClick={pick(onPick)}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {active && (
        <Check size={14} className="shrink-0 text-primary" aria-hidden />
      )}
    </button>
  );

  return createPortal(
    <div
      ref={root}
      role="menu"
      aria-label={tr("Åtgärder för ärendet")}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: x, top: y }}
      className="pop-in fixed z-[70] max-h-[min(24rem,calc(100vh-1rem))] w-56 overflow-y-auto rounded-lg border border-line bg-surface p-1 text-ink shadow-lg"
    >
      {view === "root" && (
        <>
          {onOpen && (
            <button
              type="button"
              role="menuitem"
              className={ITEM}
              onClick={pick(onOpen)}
            >
              <ExternalLink size={14} className="text-muted" aria-hidden />{" "}
              {tr("Öppna")}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            onClick={async () => {
              await navigator.clipboard
                .writeText(
                  `${window.location.origin}/kunder/${card.project_id}?arende=${card.id}`,
                )
                .catch(() => {});
              setCopied(true);
            }}
          >
            {copied ? (
              <Check size={14} className="text-primary" aria-hidden />
            ) : (
              <Link2 size={14} className="text-muted" aria-hidden />
            )}
            {copied ? tr("Kopierad") : tr("Kopiera länk")}
          </button>
          {onToggleSelect && (
            <button
              type="button"
              role="menuitem"
              className={ITEM}
              onClick={pick(onToggleSelect)}
            >
              <ListChecks size={14} className="text-muted" aria-hidden />{" "}
              {selected ? tr("Avmarkera") : tr("Markera")}
            </button>
          )}
          <div className="my-1 border-t border-line" role="separator" />
          {meId != null && card.assignee_id !== meId && (
            <button
              type="button"
              role="menuitem"
              className={ITEM}
              onClick={pick(() => onAssign(meId))}
            >
              <UserCheck size={14} className="text-muted" aria-hidden />{" "}
              {tr("Tilldela mig")}
            </button>
          )}
          {sub(tr("Tilldela"), <UserRound size={14} aria-hidden />, "assign")}
          {sub(
            tr("Status"),
            <CircleDot size={14} aria-hidden />,
            "status",
            onLoadStatuses,
          )}
          {sub(tr("Prioritet"), <Flag size={14} aria-hidden />, "priority")}
          {extra.length > 0 && (
            <div className="my-1 border-t border-line" role="separator" />
          )}
          {extra.map((a, i) =>
            a.sub ? (
              <span key={a.label}>{sub(a.label, a.icon, i)}</span>
            ) : (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                className={ITEM}
                onClick={pick(() => a.onPick?.())}
              >
                <span className="text-muted">{a.icon}</span> {a.label}
              </button>
            ),
          )}
        </>
      )}
      {view === "assign" && (
        <>
          {back(tr("Tilldela"))}
          {people.map((p) =>
            option(
              p.id,
              p.full_name ?? p.email ?? "",
              card.assignee_id === p.id,
              () => onAssign(p.id),
            ),
          )}
          {option(
            "none",
            <span className="text-muted">{tr("Ingen")}</span>,
            card.assignee_id == null,
            () => onAssign(null),
          )}
        </>
      )}
      {view === "status" && (
        <>
          {back(tr("Status"))}
          {statusNames == null && (
            <p className="px-2 py-1.5 text-sm text-muted">{tr("Hämtar …")}</p>
          )}
          {statusNames?.length === 0 && (
            <p className="px-2 py-1.5 text-sm text-muted">
              {tr("Ärendena har inga gemensamma statusar.")}
            </p>
          )}
          {statusNames?.map((name) =>
            option(name, tr(name), false, () => onStatus(name)),
          )}
        </>
      )}
      {view === "priority" && (
        <>
          {back(tr("Prioritet"))}
          {PRIORITIES.map((p) =>
            option(
              p,
              <span className="flex items-center gap-2">
                <PriorityIcon priority={p} /> {tr(PRIORITY_LABEL[p])}
              </span>,
              card.priority === p,
              () => onPriority(p),
            ),
          )}
        </>
      )}
      {typeof view === "number" && extra[view]?.sub && (
        <>
          {back(extra[view].label)}
          {extra[view].sub.map((s) =>
            option(s.label, s.label, false, s.onPick),
          )}
        </>
      )}
    </div>,
    document.body,
  );
}
