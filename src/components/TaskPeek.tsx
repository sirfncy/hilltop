"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, Clock } from "lucide-react";
import { peekTask, type TaskPeek as Peek } from "@/lib/actions/tasks";
import { Avatar } from "@/components/AssigneeMenu";
import { TASK_STATUS } from "@/components/TaskChip";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { formatHours } from "@/lib/format";

/** Redan hämtade ärenden (null = finns inte eller får inte ses), delas av hela sidan en kort stund. */
const cache = new Map<string, Promise<Peek | null>>();
const load = (key: string) => {
  let p = cache.get(key);
  if (!p) {
    p = peekTask(key).catch(() => null);
    cache.set(key, p);
    setTimeout(() => cache.delete(key), 60_000);
  }
  return p;
};

const WIDTH = 288;

/**
 * Förhandsvisning av ett ärende: håll pekaren över en ärendenyckel (ett element med data-task-peek="HIL-12")
 * så visas titel, status, ansvarig, estimat och datum. Ligger en gång i layouten och lyssnar på hela sidan.
 */
export function TaskPeek() {
  const tr = useT();
  const locale = useLocale();
  const [shown, setShown] = useState<{ peek: Peek; left: number; top: number; above: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef<Element | null>(null);

  useEffect(() => {
    if (!matchMedia("(hover: hover)").matches) return;
    const hide = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      current.current = null;
      setShown(null);
    };
    const onOver = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target.closest("[data-task-peek]") : null;
      if (el === current.current) return;
      hide();
      const key = el?.getAttribute("data-task-peek");
      if (!el || !key || document.documentElement.classList.contains("lift-dragging")) return;
      current.current = el;
      timer.current = setTimeout(async () => {
        const peek = await load(key);
        if (current.current !== el || !peek || !el.isConnected) return;
        const r = el.getBoundingClientRect();
        const above = r.bottom + 150 > window.innerHeight;
        setShown({
          peek,
          left: Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8)),
          top: above ? r.top - 6 : r.bottom + 6,
          above,
        });
      }, 350);
    };
    document.addEventListener("mouseover", onOver);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  if (!shown) return null;
  const { peek } = shown;
  const tone = TASK_STATUS[peek.status];
  return createPortal(
    <div
      role="tooltip"
      className="task-peek pointer-events-none fixed z-[70] rounded-xl border border-line bg-surface p-3 text-left shadow-float"
      style={{ left: shown.left, top: shown.top, width: WIDTH, translate: shown.above ? "0 -100%" : undefined }}
    >
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{peek.key}</span>
        {peek.project_name && <span className="truncate">{peek.project_name}</span>}
      </div>
      <p className={`mt-2 line-clamp-2 text-sm font-medium leading-snug ${peek.status === "done" ? "text-muted line-through" : "text-ink"}`}>{peek.title}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span className={`size-2 shrink-0 rounded-full ${tone.dot}`} aria-hidden />
          {peek.column ? tr(peek.column) : tr(tone.label)}
        </span>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Avatar name={peek.assignee_name} src={peek.assignee_avatar} />
          <span className="truncate">{peek.assignee_name ?? tr("Ingen tilldelad")}</span>
        </span>
        {peek.estimate_hours != null && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock size={12} aria-hidden />
            {formatHours(peek.estimate_hours)}
          </span>
        )}
        {peek.due_date && (
          <span className="inline-flex items-center gap-1">
            <CalendarDays size={12} aria-hidden />
            {new Date(peek.due_date + "T00:00").toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short" })}
          </span>
        )}
      </div>
    </div>,
    document.body,
  );
}
