"use client";

import { useTaskSelection } from "@/lib/hooks/useTaskSelection";
import { EmptyState } from "@/components/EmptyState";
import { openCreate } from "@/lib/dockEvents";
import { Notice } from "@/components/Notice";
import { TaskColumnsHeader, TaskList, TaskRow } from "@/components/TaskTable";
import { TaskPanel } from "@/components/LazyPanels";
import type { MyWorkCard } from "@/lib/data/myWork";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import type { Epic, Person } from "@/lib/types";
import { useT } from "@/components/LocaleProvider";

const byDue = (a: MyWorkCard, b: MyWorkCard) =>
  (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.project_name.localeCompare(b.project_name, "sv");

/** Mitt arbete: "Att göra" (på ett bräde) och "Senare" (inte på ett bräde). Allt går att ändra direkt i raden. */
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
  const tr = useT();
  const { cards, epics, patch, move, addEpic, error, setOpenId, panel } = useTaskCards(serverCards, serverEpics, people);
  const editing = { people, epics, patch, move, addEpic };
  const all = cards as MyWorkCard[];
  const sections: { title: string; empty: string; action?: { label: string; onClick: () => void }; rows: MyWorkCard[] }[] = [
    {
      title: tr("Att göra"),
      empty: tr("Inget på brädet just nu."),
      action: { label: tr("Skapa ärende"), onClick: openCreate },
      rows: all.filter((c) => c.on_board).sort(byDue),
    },
    {
      title: tr("Senare"),
      empty: tr("Inget planerat för senare."),
      rows: all.filter((c) => !c.on_board).sort(byDue),
    },
  ];

  const { selected, select, bar, openMenu } = useTaskSelection({ cards, visibleIds: sections.flatMap((x) => x.rows.map((c) => c.id)), people, patch, move, meId, onOpen: setOpenId });

  return (
    <>
      {bar}
      {error && <Notice tone="error" className="mb-3">{error}</Notice>}
      <div className="space-y-10">
        {sections.map((s) => (
          <section key={s.title} aria-label={s.title}>
            <h2 className="mb-3 font-medium">
              {s.title} <span className="font-normal text-muted">({s.rows.length})</span>
            </h2>
            {s.rows.length === 0 ? (
              <EmptyState action={s.action}>{s.empty}</EmptyState>
            ) : (
              <TaskList>
                <li><TaskColumnsHeader /></li>
                {s.rows.map((t) => (
                  <li key={t.id} className="last:rounded-b-xl">
                    <TaskRow card={t} editing={editing} open={panel?.card.id === t.id} onOpen={() => setOpenId(t.id)} onContextMenu={(e) => openMenu(e, t)} selected={selected.has(t.id)} onSelect={(range) => select(t.id, range)} />
                  </li>
                ))}
              </TaskList>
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
