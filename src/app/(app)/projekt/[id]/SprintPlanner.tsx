"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Flag } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { PriorityIcon } from "@/components/TaskBits";
import { planNextSprint, setTaskSprint } from "@/lib/actions/projectExtras";
import { formatHours } from "@/lib/format";
import type { PlanTask, SprintPlan } from "@/lib/data/projectExtras";
import type { Person } from "@/lib/types";

const shortDate = (d: string) => new Date(d + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" });

/**
 * Backlog och nästa sprint. Flytta ärenden upp till nästa sprint och se direkt
 * hur många timmar varje person får. Starta sprinten från brädet.
 */
export function SprintPlanner({
  projectId,
  plan,
  people,
  sprintCount,
  suggestedEnd,
}: {
  projectId: string;
  plan: SprintPlan;
  people: Person[];
  sprintCount: number;
  suggestedEnd: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Lokala flyttar visas direkt
  const [moved, setMoved] = useState<Record<string, string | null>>({});
  const all = [...plan.plannedTasks, ...plan.backlog];
  const sprintOf = (t: PlanTask) => (t.id in moved ? moved[t.id] : t.sprint_id);
  const planned = plan.planned ? all.filter((t) => sprintOf(t) === plan.planned!.id) : [];
  const backlog = all.filter((t) => !plan.planned || sprintOf(t) !== plan.planned.id);

  const move = (t: PlanTask, sprintId: string | null) => {
    setMoved((m) => ({ ...m, [t.id]: sprintId }));
    startTransition(async () => {
      const res = await setTaskSprint(projectId, t.id, sprintId);
      if (res.error) {
        setError(res.error);
        setMoved((m) => {
          const next = { ...m };
          delete next[t.id];
          return next;
        });
      } else setError(null);
    });
  };

  return (
    <div className="space-y-8">
      {error && (
        <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">
          {error}
        </p>
      )}

      {plan.active && (
        <p className="flex items-center gap-2 text-sm text-ink-2">
          <Flag size={14} className="text-primary" />
          Pågår: <span className="font-medium text-ink">{plan.active.name}</span>
          {plan.active.ends_on && <span className="text-muted">· slutar {shortDate(plan.active.ends_on)}</span>}
          <span className="text-muted">· {plan.activeTasks.length} öppna ärenden</span>
        </p>
      )}

      <section>
        {plan.planned ? (
          <>
            <div className="flex items-baseline gap-2">
              <h2 className="font-medium">Nästa sprint: {plan.planned.name}</h2>
              {plan.planned.ends_on && <span className="text-sm text-muted">slutar {shortDate(plan.planned.ends_on)}</span>}
              <span className="ml-auto text-sm text-muted">{formatHours(sum(planned))} estimerat</span>
            </div>
            <Load tasks={planned} people={people} />
            <TaskList
              tasks={planned}
              people={people}
              empty="Flytta upp ärenden från backloggen."
              action={(t) => (
                <MoveButton label="Tillbaka till backloggen" onClick={() => move(t, null)}>
                  <ArrowDown size={14} />
                </MoveButton>
              )}
            />
            <p className="mt-2 text-xs text-muted">Starta sprinten från brädet när den pågående är stängd.</p>
          </>
        ) : (
          <NewPlannedSprint
            pending={pending}
            defaultName={`Sprint ${sprintCount + 1}`}
            defaultEnd={suggestedEnd}
            onCreate={(name, end) =>
              startTransition(async () => {
                const res = await planNextSprint(projectId, name, end);
                setError(res.error ?? null);
              })
            }
          />
        )}
      </section>

      <section>
        <div className="flex items-baseline gap-2">
          <h2 className="font-medium">Backlog</h2>
          <span className="text-sm text-muted">
            {backlog.length} ärenden · {formatHours(sum(backlog))}
          </span>
        </div>
        <TaskList
          tasks={backlog}
          people={people}
          empty="Backloggen är tom."
          action={(t) =>
            plan.planned ? (
              <MoveButton label={`Lägg i ${plan.planned.name}`} onClick={() => move(t, plan.planned!.id)}>
                <ArrowUp size={14} />
              </MoveButton>
            ) : null
          }
        />
      </section>
    </div>
  );
}

const sum = (list: PlanTask[]) => list.reduce((s, t) => s + (t.estimate_hours ?? 0), 0);

/** Timmar per person i sprinten. */
function Load({ tasks, people }: { tasks: PlanTask[]; people: Person[] }) {
  const byPerson = new Map<string, number>();
  for (const t of tasks) byPerson.set(t.assignee_id ?? "none", (byPerson.get(t.assignee_id ?? "none") ?? 0) + (t.estimate_hours ?? 0));
  if (byPerson.size === 0) return null;
  return (
    <ul aria-label="Timmar per person" className="mt-3 flex flex-wrap gap-2">
      {[...byPerson.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([id, hours]) => {
          const p = people.find((x) => x.id === id);
          const name = p ? (p.full_name ?? p.email) : null;
          return (
            <li key={id} className="flex items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pl-0.5 pr-2.5 text-sm">
              <Avatar name={name} src={p?.avatar_url} />
              <span className="text-ink-2">{name?.split(" ")[0] ?? "Ej tilldelad"}</span>
              <span className="font-medium tabular-nums">{formatHours(hours)}</span>
            </li>
          );
        })}
    </ul>
  );
}

function TaskList({
  tasks,
  people,
  empty,
  action,
}: {
  tasks: PlanTask[];
  people: Person[];
  empty: string;
  action: (t: PlanTask) => React.ReactNode;
}) {
  return (
    <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
      {tasks.length === 0 && <li className="px-4 py-3 text-sm text-muted">{empty}</li>}
      {tasks.map((t) => {
        const p = people.find((x) => x.id === t.assignee_id);
        return (
          <li key={t.id} className="flex items-center gap-3 px-4 py-2 text-sm">
            <PriorityIcon priority={t.priority} size={13} />
            {t.key && <span className="w-14 shrink-0 text-xs text-muted">{t.key}</span>}
            <span className="min-w-0 flex-1 truncate">{t.title}</span>
            {t.estimate_hours != null && <span className="shrink-0 text-xs text-muted">{formatHours(t.estimate_hours)}</span>}
            <Avatar name={p ? (p.full_name ?? p.email) : null} src={p?.avatar_url} />
            {action(t)}
          </li>
        );
      })}
    </ul>
  );
}

function MoveButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-primary">
      {children}
    </button>
  );
}

function NewPlannedSprint({
  pending,
  defaultName,
  defaultEnd,
  onCreate,
}: {
  pending: boolean;
  defaultName: string;
  defaultEnd: string;
  onCreate: (name: string, end: string | null) => void;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        onCreate(String(f.get("name") ?? ""), String(f.get("end") ?? "") || null);
      }}
      className="flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-line-strong p-4"
    >
      <div className="w-full">
        <h2 className="font-medium">Planera nästa sprint</h2>
        <p className="text-sm text-muted">Välj ärenden ur backloggen och se hur mycket varje person får.</p>
      </div>
      <label className="text-sm">
        <span className="block text-xs text-ink-2">Namn</span>
        <input name="name" defaultValue={defaultName} required className="mt-1 rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
      </label>
      <label className="text-sm">
        <span className="block text-xs text-ink-2">Slutar</span>
        <input name="end" type="date" defaultValue={defaultEnd} className="mt-1 rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
      >
        Skapa
      </button>
    </form>
  );
}
