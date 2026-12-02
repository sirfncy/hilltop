"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { AssigneeMenu } from "@/components/AssigneeMenu";
import { EpicChip } from "@/components/EpicMenu";
import { SeenIcon, formatSeen } from "@/components/Seen";
import { SortToggle } from "@/components/SortToggle";
import { TaskPanel } from "@/components/TaskPanel";
import { byEpic, useTaskCards } from "@/lib/hooks/useTaskCards";
import type { BoardCard, Epic, Person } from "@/lib/types";

const STATUS: Record<BoardCard["status"], { label: string; tone: string }> = {
  inbox: { label: "Inkorg", tone: "bg-subtle text-ink-2" },
  todo: { label: "Att göra", tone: "bg-subtle text-ink-2" },
  in_progress: { label: "Pågår", tone: "bg-sun-100 text-sun-900" },
  done: { label: "Klart", tone: "bg-leaf-100 text-leaf-900" },
};

const number = (c: BoardCard) => Number(c.key?.split("-").pop()) || 0;

/** Projektets tasks som lista. Klicka på en rad för att öppna sidopanelen. */
export function ProjectTasks({
  projectId,
  cards: serverCards,
  epics: serverEpics,
  people,
}: {
  projectId: string;
  cards: BoardCard[];
  epics: Epic[];
  people: Person[];
}) {
  const { cards, epics, patch, move, addEpic, error } = useTaskCards(serverCards, serverEpics, people);
  const [sort, setSort] = useState<"number" | "epic">("number");
  const [openId, setOpenId] = useState<string | null>(null);
  const openCard = cards.find((c) => c.id === openId) ?? null;

  const list = [...cards].sort((a, b) => (sort === "epic" ? byEpic(a, b) : 0) || number(a) - number(b));

  if (cards.length === 0) return <p className="mt-6 text-muted">Inga tasks än. Skriv en ovan och tryck Enter.</p>;

  return (
    <>
      <div className="mt-6 mb-2 flex items-center justify-between">
        <p className="text-xs text-muted">{cards.length} tasks</p>
        <SortToggle
          value={sort}
          onChange={setSort}
          options={[
            ["number", "Nummer"],
            ["epic", "Epic"],
          ]}
        />
      </div>

      {error && (
        <p role="alert" className="mb-2 rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">
          {error}
        </p>
      )}

      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {list.map((t) => {
          const done = t.status === "done";
          return (
            <li
              key={t.id}
              role="button"
              tabIndex={0}
              aria-label={`${t.key ?? ""} ${t.title}. Öppna`}
              onClick={() => setOpenId(t.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setOpenId(t.id);
                }
              }}
              className={`flex cursor-pointer items-center gap-4 px-5 py-3 transition-colors hover:bg-subtle ${
                openId === t.id ? "bg-subtle" : ""
              }`}
            >
              <span className="w-16 shrink-0 text-xs text-muted">{t.key}</span>
              <span className={`min-w-0 flex-1 truncate ${done ? "text-muted line-through" : ""}`}>{t.title}</span>
              {(() => {
                const epic = epics.find((e) => e.id === t.epic_id);
                return (
                  epic && (
                    <span className="text-[11px]">
                      <EpicChip name={epic.name} color={epic.color} />
                    </span>
                  )
                );
              })()}
              {t.estimate_hours != null && <span className="text-xs text-muted">{t.estimate_hours} h</span>}
              {t.due_date && (
                <span className="inline-flex items-center gap-1 text-xs text-muted">
                  <CalendarDays size={12} />
                  {new Date(t.due_date + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" })}
                </span>
              )}
              <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS[t.status].tone}`}>
                {STATUS[t.status].label}
              </span>
              {t.assignee_id && t.assignee_seen_at && (
                <SeenIcon label={`Sedd av ${t.assignee_name ?? "tilldelad"} · ${formatSeen(t.assignee_seen_at)}`} />
              )}
              <AssigneeMenu people={people} value={t.assignee_id} onChange={(assignee_id) => patch(t.id, { assignee_id })} />
            </li>
          );
        })}
      </ul>

      {openCard && (
        <TaskPanel
          card={openCard}
          people={people}
          epics={epics}
          onCreateEpic={(name, color) => addEpic(projectId, name, color)}
          onPatch={(change) => patch(openCard.id, change)}
          onMove={(column) => move(openCard.id, column)}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}
