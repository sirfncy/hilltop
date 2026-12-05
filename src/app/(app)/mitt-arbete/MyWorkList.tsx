"use client";

import { CalendarDays, ListTree } from "lucide-react";
import { AssigneeMenu } from "@/components/AssigneeMenu";
import { EpicChip } from "@/components/EpicMenu";
import { Notice } from "@/components/Notice";
import { SeenIcon, formatSeen } from "@/components/Seen";
import { PriorityIcon } from "@/components/TaskBits";
import { TaskPanel } from "@/components/TaskPanel";
import type { MyWorkCard } from "@/lib/data/myWork";
import { formatHours } from "@/lib/format";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import type { BoardCard, Epic, Person } from "@/lib/types";
import { useTimeZone } from "@/components/TimeZoneProvider";

const STATUS: Record<BoardCard["status"], { label: string; tone: string }> = {
  inbox: { label: "Inkorg", tone: "bg-subtle text-ink-2" },
  todo: { label: "Att göra", tone: "bg-subtle text-ink-2" },
  in_progress: { label: "Pågår", tone: "bg-sun-100 text-sun-900" },
  done: { label: "Klart", tone: "bg-leaf-100 text-leaf-900" },
};

const shortDate = (d: string) => new Date(d + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" });
const byDue = (a: MyWorkCard, b: MyWorkCard) =>
  (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.project_name.localeCompare(b.project_name, "sv");

/** Mitt arbete: "Att göra" (på ett bräde) och "Senare" (inte på ett bräde). Klick på en rad öppnar ärendet. */
export function MyWorkList({
  cards: serverCards,
  epics: serverEpics,
  people,
  meId,
}: {
  cards: MyWorkCard[];
  epics: Epic[];
  people: Person[];
  meId: string | null;
}) {
  const tz = useTimeZone();
  const { cards, epics, patch, addEpic, error, setOpenId, panel } = useTaskCards(serverCards, serverEpics, people);
  const all = cards as MyWorkCard[];
  const sections = [
    { title: "Att göra", empty: "Inget på brädet just nu.", rows: all.filter((c) => c.on_board).sort(byDue) },
    { title: "Senare", empty: "Inget planerat för senare.", rows: all.filter((c) => !c.on_board).sort(byDue) },
  ];

  return (
    <>
      {error && <Notice tone="error" className="mb-3">{error}</Notice>}
      <div className="space-y-10">
        {sections.map((s) => (
          <section key={s.title} aria-label={s.title}>
            <h2 className="mb-3 font-medium">
              {s.title} <span className="font-normal text-muted">({s.rows.length})</span>
            </h2>
            {s.rows.length === 0 ? (
              <p className="rounded-xl border border-line bg-surface px-5 py-3 text-sm text-muted">{s.empty}</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {s.rows.map((t) => {
                  const epic = epics.find((e) => e.id === t.epic_id);
                  return (
                    <li key={t.id}>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={`${t.key ?? ""} ${t.title}. Öppna`}
                        onClick={() => setOpenId(t.id)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setOpenId(t.id);
                          }
                        }}
                        className={`flex cursor-pointer items-center gap-3 py-2.5 pl-5 pr-4 transition-colors hover:bg-subtle ${panel?.card.id === t.id ? "bg-subtle" : ""}`}
                      >
                        <span className="w-16 shrink-0 text-xs text-muted">{t.key}</span>
                        {t.priority !== "medium" && <PriorityIcon priority={t.priority} size={13} />}
                        <span className="min-w-0 flex-1 truncate">{t.title}</span>
                        {t.subtasks.total > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted" title={`${t.subtasks.done} av ${t.subtasks.total} deluppgifter klara`}>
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
                        <AssigneeMenu people={people} value={t.assignee_id} onChange={(assignee_id) => patch(t.id, { assignee_id })} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
      {panel && (
        <TaskPanel {...panel} people={people} epics={epics} meId={meId} onCreateEpic={(name, color) => addEpic(panel.card.project_id, name, color)} />
      )}
    </>
  );
}
