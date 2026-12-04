"use client";

import { useRef, useState, useTransition } from "react";
import { Plus, Video, X } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { createPlannedTask, setPlannerDone } from "@/lib/actions/planner";
import type { Person, Task } from "@/lib/types";
import { MeetingDialog } from "./MeetingDialog";

const START_HOUR = 8;
const END_HOUR = 17;
const HOUR_PX = 64;
const TZ = "Europe/Stockholm";
const SOURCE_LABEL: Record<Task["source"], string> = {
  manual: "",
  jira: "Jira",
  gmail: "Gmail",
  calendar: "Kalender",
  severa: "Severa",
  slack: "Slack",
  claude: "Claude",
};

type Day = { name: string; iso: string; dayOfMonth: number };
type ProjectOption = { id: string; name: string; code: string | null };
type Draft = { date: string; start: string | null; end: string | null };

/** Klockslag i svensk tid, så att server och webbläsare räknar likadant. */
function clock(iso: string) {
  const parts = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return { h, m, label: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` };
}

const pad = (n: number) => String(n).padStart(2, "0");
const toTime = (hours: number) => `${pad(Math.floor(hours))}:${pad(Math.round((hours % 1) * 60))}`;

/**
 * Veckoplanen: allt kan bockas av (med tid → tidrapport), och nya ärenden
 * läggs till med knappen uppe till höger eller genom att klicka i kalendern.
 */
export function WeekView({
  eyebrow,
  title,
  days,
  todayISO,
  tasks,
  projects,
  demo,
  people,
}: {
  eyebrow: string;
  title: string;
  days: Day[];
  todayISO: string;
  tasks: Task[];
  projects: ProjectOption[];
  demo: boolean;
  people: Person[];
}) {
  const [meeting, setMeeting] = useState(false);
  // Bockar som ändrats här men inte hunnit komma tillbaka från servern
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [prevTasks, setPrevTasks] = useState(tasks);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [, startTransition] = useTransition();

  if (tasks !== prevTasks) {
    setPrevTasks(tasks);
    setOverrides({});
  }

  const isDone = (t: Task) => overrides[t.id] ?? t.status === "done";

  function toggle(t: Task, done: boolean) {
    setOverrides((o) => ({ ...o, [t.id]: done }));
    setError(null);
    if (demo) return; // demoläge: bara på skärmen
    startTransition(async () => {
      const res = await setPlannerDone(
        t.source === "calendar" && t.id.startsWith("gcal-")
          ? {
              kind: "event",
              eventId: t.id.slice(5),
              title: t.title,
              date: t.scheduled_date ?? todayISO,
              start_at: t.start_at,
              end_at: t.end_at,
            }
          : { kind: "task", taskId: t.id },
        done,
      );
      if (res.error) {
        setOverrides((o) => ({ ...o, [t.id]: !done }));
        setError(res.error);
      }
    });
  }

  const todayTasks = tasks.filter((t) => t.scheduled_date === todayISO && !isDone(t));
  const card = (t: Task, timed = false, short = false) => (
    <TaskCard key={t.id} task={t} done={isDone(t)} timed={timed} short={short} onToggle={(d) => toggle(t, d)} />
  );

  return (
    <div className="flex h-full flex-col page">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        actions={
          <>
            <button
              type="button"
              onClick={() => setMeeting(true)}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
            >
              <Video size={16} />
              Nytt möte
            </button>
            <button
              type="button"
              onClick={() => setDraft({ date: days.some((d) => d.iso === todayISO) ? todayISO : days[0].iso, start: null, end: null })}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover"
            >
              <Plus size={16} />
              Nytt ärende
            </button>
          </>
        }
      />

      {meeting && <MeetingDialog people={people} defaultDate={days.some((d) => d.iso === todayISO) ? todayISO : days[0].iso} onClose={() => setMeeting(false)} />}

      {error && (
        <p role="alert" className="mb-3 rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">
          {error}
        </p>
      )}

      <div className="flex min-h-0 flex-1 gap-4">
        {/* Veckogrid */}
        <div className="min-w-0 flex-1 overflow-auto rounded-xl border border-line bg-surface">
          <div className="grid min-w-[760px] grid-cols-[56px_repeat(5,1fr)]">
            {/* Rubrikrad */}
            <div className="sticky top-0 z-10 border-b border-line bg-surface" />
            {days.map((d) => {
              const isToday = d.iso === todayISO;
              return (
                <div
                  key={d.iso}
                  className={`sticky top-0 z-10 border-b border-l border-line px-3 py-2 ${isToday ? "bg-primary-soft" : "bg-surface"}`}
                >
                  <div className="text-[11px] uppercase tracking-wider text-muted">{d.name}</div>
                  <div className={`text-base font-medium ${isToday ? "text-primary" : ""}`}>{d.dayOfMonth}</div>
                </div>
              );
            })}

            {/* Utan tid – klick på tom yta lägger till ett ärende den dagen */}
            <div className="border-b border-line px-2 py-2 text-right text-[11px] text-muted">ej tid</div>
            {days.map((d) => (
              <div
                key={d.iso}
                onClick={(e) => e.target === e.currentTarget && setDraft({ date: d.iso, start: null, end: null })}
                title="Klicka för att lägga till ett ärende"
                className="group min-h-10 cursor-pointer space-y-1.5 border-b border-l border-line p-2 hover:bg-subtle/60"
              >
                {tasks.filter((t) => t.scheduled_date === d.iso && !t.start_at).map((t) => card(t))}
              </div>
            ))}

            {/* Tidsaxel */}
            <div className="relative" style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}>
              {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                <div key={i} className="absolute right-2 text-[11px] text-muted" style={{ top: i * HOUR_PX + 4 }}>
                  {pad(START_HOUR + i)}:00
                </div>
              ))}
            </div>
            {days.map((d) => (
              <DayColumn key={d.iso} onPick={(hour) => setDraft({ date: d.iso, start: toTime(hour), end: toTime(hour + 0.5) })}>
                {layoutDay(tasks.filter((t) => t.scheduled_date === d.iso && t.start_at)).map(({ task: t, startH, endH, col, cols }) => {
                  const top = (startH - START_HOUR) * HOUR_PX;
                  const height = Math.max((endH - startH) * HOUR_PX, 24);
                  return (
                    <div
                      key={t.id}
                      className="absolute px-0.5"
                      style={{
                        top: top + 1,
                        height: height - 2,
                        left: `calc(${(col / cols) * 100}% + 4px)`,
                        width: `calc(${100 / cols}% - 8px)`,
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {card(t, true, endH - startH < 0.75)}
                    </div>
                  );
                })}
              </DayColumn>
            ))}
          </div>
        </div>

        {/* Gör idag */}
        <aside className="hidden w-64 shrink-0 flex-col rounded-xl border border-line bg-surface xl:flex">
          <div className="border-b border-line px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-muted">Gör idag</div>
            <div className="mt-0.5">{todayTasks.length} kvar</div>
          </div>
          <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
            {todayTasks.length === 0 ? (
              <p className="pt-6 text-center text-muted">Inget kvar för idag.</p>
            ) : (
              todayTasks.map((t) => card(t))
            )}
          </div>
          <p className="border-t border-line px-4 py-3 text-xs text-muted">
            Klicka i kalendern för att lägga till ett ärende. Bocka av så rapporteras tiden.
          </p>
        </aside>
      </div>

      {draft && <NewTaskDialog key={`${draft.date}-${draft.start}`} draft={draft} days={days} projects={projects} demo={demo} onClose={() => setDraft(null)} />}
    </div>
  );
}

const hourOf = (iso: string) => {
  const c = clock(iso);
  return c.h + c.m / 60;
};

/**
 * Placerar dagens tidsatta saker. Det som överlappar i tid läggs bredvid varandra
 * (som i Google Kalender), så två ärenden samtidigt syns båda.
 */
function layoutDay(items: Task[]) {
  const placed = items
    .map((task) => {
      const startH = hourOf(task.start_at!);
      const endH = Math.max(task.end_at ? hourOf(task.end_at) : startH + 0.5, startH + 0.25);
      return { task, startH, endH, col: 0, cols: 1 };
    })
    .sort((a, b) => a.startH - b.startH || b.endH - a.endH);

  // Gruppera det som hänger ihop i tid, och ge varje sak första lediga kolumn
  let group: typeof placed = [];
  let groupEnd = -1;
  const finish = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    group.forEach((g) => (g.cols = cols));
  };
  for (const item of placed) {
    if (item.startH >= groupEnd) {
      finish();
      group = [];
      groupEnd = -1;
    }
    const colEnds: number[] = [];
    group.forEach((g) => (colEnds[g.col] = Math.max(colEnds[g.col] ?? 0, g.endH)));
    let col = colEnds.findIndex((end) => end <= item.startH);
    if (col === -1) col = colEnds.length;
    item.col = col;
    group.push(item);
    groupEnd = Math.max(groupEnd, item.endH);
  }
  finish();
  return placed;
}

/** En dag i tidsrutnätet. Klick på tom yta väljer närmaste halvtimme. */
function DayColumn({ children, onPick }: { children: React.ReactNode; onPick: (hour: number) => void }) {
  return (
    <div
      className="relative cursor-pointer border-l border-line"
      title="Klicka för att lägga till ett ärende här"
      onClick={(e) => {
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        const hour = START_HOUR + Math.floor(y / (HOUR_PX / 2)) / 2;
        onPick(Math.min(Math.max(hour, START_HOUR), END_HOUR - 0.5));
      }}
    >
      {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
        <div key={i} className="border-b border-line/70" style={{ height: HOUR_PX }}>
          <div className="h-1/2 border-b border-dashed border-line/50 hover:bg-subtle/60" />
          <div className="h-1/2 hover:bg-subtle/60" />
        </div>
      ))}
      {children}
    </div>
  );
}

function TaskCard({ task, done, timed, short, onToggle }: { task: Task; done: boolean; timed?: boolean; short?: boolean; onToggle: (done: boolean) => void }) {
  const tone = done
    ? "border-transparent bg-subtle text-muted"
    : task.is_event
      ? "border-transparent bg-leaf-300/60"
      : "border-leaf-300 bg-leaf-100";

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`flex cursor-default gap-1.5 overflow-hidden rounded-md border px-1.5 text-xs ${short ? "h-full items-center" : timed ? "h-full items-start py-1" : "items-start py-1.5"} ${tone}`}
    >
      <input
        type="checkbox"
        checked={done}
        onChange={(e) => onToggle(e.target.checked)}
        className={`shrink-0 cursor-pointer accent-primary ${short ? "" : "mt-0.5"}`}
        aria-label={`${task.title} klar`}
      />
      <div className="min-w-0" title={task.title}>
        <div className={`leading-snug ${short ? "truncate" : ""} ${done ? "line-through" : "font-medium"}`}>{task.title}</div>
        {timed && !short && task.start_at && (
          <div className="mt-0.5 text-[11px] text-muted">
            {clock(task.start_at).label}
            {task.end_at && `–${clock(task.end_at).label}`}
            {task.source !== "manual" && ` · ${SOURCE_LABEL[task.source]}`}
          </div>
        )}
      </div>
    </div>
  );
}

function NewTaskDialog({
  draft,
  days,
  projects,
  demo,
  onClose,
}: {
  draft: Draft;
  days: Day[];
  projects: ProjectOption[];
  demo: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [timed, setTimed] = useState(Boolean(draft.start));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !el.open) {
          el.showModal();
          el.querySelector<HTMLInputElement>("input[name=title]")?.focus();
        }
      }}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      aria-labelledby="new-task-title"
      className="m-auto w-full max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/20"
    >
      <form
        className="p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const date = String(f.get("date"));
          const at = (name: string) => (timed && f.get(name) ? new Date(`${date}T${f.get(name)}`).toISOString() : null);
          startTransition(async () => {
            const res = await createPlannedTask({
              title: String(f.get("title") ?? ""),
              projectId: (f.get("project") as string) || null,
              date,
              start_at: at("start"),
              end_at: at("end"),
            });
            if (res.error) return setError(res.error);
            dialog.current?.close();
          });
        }}
      >
        <div className="flex items-start justify-between">
          <h2 id="new-task-title" className="font-display text-lg font-medium">
            Nytt ärende
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Stäng" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>

        <label className="mt-5 block">
          <span className="block text-xs text-ink-2">Vad ska göras?</span>
          <input name="title" required className="mt-1 w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary" />
        </label>

        <label className="mt-4 block">
          <span className="block text-xs text-ink-2">Projekt</span>
          <select name="project" defaultValue="" className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary">
            <option value="">Inget projekt</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.code} · ` : ""}
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-4 block">
          <span className="block text-xs text-ink-2">Dag</span>
          <select name="date" defaultValue={draft.date} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary">
            {days.map((d) => (
              <option key={d.iso} value={d.iso}>
                {d.name} {d.dayOfMonth}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-4 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} className="accent-primary" />
          Lägg in en tid i kalendern
        </label>
        {timed && (
          <div className="mt-2 flex items-center gap-2">
            <input name="start" type="time" step={900} required defaultValue={draft.start ?? "09:00"} aria-label="Starttid" className="rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
            <span className="text-muted">–</span>
            <input name="end" type="time" step={900} required defaultValue={draft.end ?? "09:30"} aria-label="Sluttid" className="rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 text-sm text-alert">
            {error}
          </p>
        )}
        {demo && <p className="mt-3 text-xs text-muted">Demoläge – ärendet sparas inte.</p>}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            Avbryt
          </button>
          <button type="submit" disabled={pending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
            {pending ? "Sparar…" : "Lägg till"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
