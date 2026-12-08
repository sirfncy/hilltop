"use client";

import { LinkSpinner } from "@/components/Spinner";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CalendarCheck, ChevronLeft, ChevronRight, Video, X } from "lucide-react";
import type { InboxTodo } from "@/lib/data/inbox";
import { PageHeader } from "@/components/PageHeader";
import { createPlannedTask, getPlannable, scheduleExisting, setPlannerDone, type PlannableItem } from "@/lib/actions/planner";
import type { Person, Task } from "@/lib/types";
import { ABSENCE_LABEL, ABSENCE_STYLE, type Absence } from "@/lib/absence";
import { MeetingDialog } from "./MeetingDialog";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { clockInTz, zonedToUtc } from "@/lib/timezone";
import { t, type Locale } from "@/lib/i18n";

const START_HOUR = 8;
const END_HOUR = 18;
const HOUR_PX = 64;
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
type Draft = { date: string; start: string; end: string; todo?: InboxTodo };
type Pending = { task: Task };

/** Klockslag i användarens tidszon, så att server och webbläsare räknar likadant. */
function clock(iso: string, tz: string) {
  const label = clockInTz(iso, tz);
  const [h, m] = label.split(":").map(Number);
  return { h, m, label };
}

const pad = (n: number) => String(n).padStart(2, "0");
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const fromMin = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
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
  prevWeek,
  nextWeek,
  isCurrentWeek,
  absences,
  away,
  locale,
}: {
  eyebrow: string;
  title: string;
  days: Day[];
  todayISO: string;
  tasks: Task[];
  projects: ProjectOption[];
  demo: boolean;
  people: Person[];
  prevWeek: string;
  nextWeek: string;
  isCurrentWeek: boolean;
  absences: Absence[];
  away: { id: string; name: string; start: string; end: string }[];
  locale: Locale;
}) {
  const tz = useTimeZone();
  const [meeting, setMeeting] = useState<Draft | null>(null);
  const [chooser, setChooser] = useState<Draft | null>(null);
  const [ask, setAsk] = useState<Pending | null>(null);
  // Bockar som ändrats här men inte hunnit komma tillbaka från servern
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [prevTasks, setPrevTasks] = useState(tasks);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [, startTransition] = useTransition();

  if (tasks !== prevTasks) {
    setPrevTasks(tasks);
    setOverrides({});
  }

  const isDone = (t: Task) => overrides[t.id] ?? t.status === "done";

  function toggle(t: Task, done: boolean, registerDate?: string) {
    setOverrides((o) => ({ ...o, [t.id]: done }));
    setError(null);
    setNotice(null);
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
        registerDate,
      );
      if (res.error) {
        setOverrides((o) => ({ ...o, [t.id]: !done }));
        setError(res.error);
      } else if (res.needsApproval) {
        setNotice("Tiden väntar på ditt godkännande under Tidrapportering – där väljer du projekt.");
      }
    });
  }

  const defaultDay = days.some((d) => d.iso === todayISO) ? todayISO : days[0].iso;
  const defaultDraft: Draft = { date: defaultDay, start: "09:00", end: "09:30" };
  // Bockas något av som inte låg på dagens datum frågar vi vilken dag tiden ska rapporteras på
  const onToggle = (t: Task, d: boolean) => {
    if (d && t.scheduled_date && t.scheduled_date !== todayISO) setAsk({ task: t });
    else toggle(t, d);
  };
  const card = (t: Task, timed = false, short = false) => (
    <TaskCard key={t.id} task={t} done={isDone(t)} timed={timed} short={short} onToggle={(d) => onToggle(t, d)} />
  );
  const untimed = tasks.filter((t) => t.scheduled_date && !t.start_at);
  const absenceOn = (iso: string) => absences.filter((a) => a.start_date <= iso && a.end_date >= iso);
  const awayOn = (iso: string) => away.filter((a) => a.start <= iso && a.end >= iso).map((a) => a.name);
  const showTopRow = untimed.length > 0 || days.some((d) => absenceOn(d.iso).length > 0);

  return (
    <div className="flex h-full flex-col page">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        actions={
          <>
            <div className="mr-1 flex items-center gap-1">
              <Link href={`/veckoplan?v=${prevWeek}`} aria-label="Föregående vecka" className="rounded-md p-1.5 text-ink-2 hover:bg-subtle hover:text-ink">
                <LinkSpinner size={18}>
                  <ChevronLeft size={18} />
                </LinkSpinner>
              </Link>
              <Link
                href="/veckoplan"
                aria-current={isCurrentWeek ? "page" : undefined}
                className={`rounded-md px-2.5 py-1.5 text-sm hover:bg-subtle ${isCurrentWeek ? "text-muted" : "text-ink-2 hover:text-ink"}`}
              >
                <LinkSpinner size={14}>Idag</LinkSpinner>
              </Link>
              <Link href={`/veckoplan?v=${nextWeek}`} aria-label="Nästa vecka" className="rounded-md p-1.5 text-ink-2 hover:bg-subtle hover:text-ink">
                <LinkSpinner size={18}>
                  <ChevronRight size={18} />
                </LinkSpinner>
              </Link>
            </div>
          </>
        }
      />

      {meeting && <MeetingDialog people={people} defaultDate={meeting.date} defaultStart={meeting.start} defaultEnd={meeting.end} onClose={() => setMeeting(null)} />}
      {chooser && (
        <ChooseKind
          draft={chooser}
          onPick={(kind) => {
            const d = chooser;
            setChooser(null);
            if (kind === "task") setDraft(d);
            else setMeeting(d);
          }}
          onClose={() => setChooser(null)}
        />
      )}
      {ask && (
        <RegisterDayDialog
          task={ask.task}
          todayISO={todayISO}
          onPick={(date) => {
            const t = ask.task;
            setAsk(null);
            toggle(t, true, date);
          }}
          onClose={() => setAsk(null)}
        />
      )}

      {notice && !error && <Notice tone="info" className="mb-3">{notice}</Notice>}
      {error && (
        <Notice tone="error" className="mb-3">{error}</Notice>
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
                  className={`sticky top-0 z-10 border-b border-l border-line px-3 py-2 ${isToday ? "bg-subtle" : "bg-surface"}`}
                >
                  <div className="text-[11px] uppercase tracking-wider text-muted">{d.name}</div>
                  <div className={`text-base ${isToday ? "font-semibold text-primary" : "font-medium"}`}>{d.dayOfMonth}</div>
                  <AwayNote names={awayOn(d.iso)} locale={locale} />
                </div>
              );
            })}

            {/* Frånvaro och ärenden utan tid – visas bara när det finns något */}
            {showTopRow && (
              <>
                <div className="border-b border-line" />
                {days.map((d) => (
                  <div key={d.iso} className="min-h-10 space-y-1.5 border-b border-l border-line p-2">
                    {absenceOn(d.iso).map((a) => (
                      <div key={a.id} className={`rounded-md px-2 py-1 text-xs font-medium ${ABSENCE_STYLE[a.kind]} ${a.status === "pending" ? "opacity-70" : ""}`}>
                        {ABSENCE_LABEL[a.kind]}
                        {a.hours_per_day ? ` · ${a.hours_per_day} h` : ""}
                        {a.status === "pending" ? " (väntar)" : ""}
                      </div>
                    ))}
                    {untimed.filter((t) => t.scheduled_date === d.iso).map((t) => card(t))}
                  </div>
                ))}
              </>
            )}

            {/* Tidsaxel */}
            <div className="relative" style={{ height: (END_HOUR - START_HOUR) * HOUR_PX }}>
              {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
                <div key={i} className="absolute right-2 text-[11px] text-muted" style={{ top: i * HOUR_PX + 4 }}>
                  {pad(START_HOUR + i)}:00
                </div>
              ))}
            </div>
            {days.map((d) => (
              <DayColumn key={d.iso} today={d.iso === todayISO} onPick={(hour) => setChooser({ date: d.iso, start: toTime(hour), end: toTime(hour + 0.5) })}>
                {layoutDay(tasks.filter((t) => t.scheduled_date === d.iso && t.start_at), tz).map(({ task: t, startH, endH, col, cols }) => {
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

      </div>

      {draft && <NewTaskDialog key={`${draft.date}-${draft.start}-${draft.todo?.id ?? ""}`} draft={draft} days={days} projects={projects} demo={demo} locale={locale} onClose={() => setDraft(null)} />}
    </div>
  );
}

/** Diskret rad under datumet: vilka kollegor som är lediga den dagen. */
function AwayNote({ names, locale }: { names: string[]; locale: Locale }) {
  if (names.length === 0) return null;
  const first = (n: string) => n.split(" ")[0];
  const label = names.length <= 2 ? names.map(first).join(", ") : `${first(names[0])} +${names.length - 1}`;
  return (
    <div className="mt-0.5 truncate text-[11px] text-muted" title={`${t(locale, "Lediga")}: ${names.join(", ")}`}>
      {label} {t(locale, names.length === 1 ? "ledig" : "lediga")}
    </div>
  );
}

const hourOf = (iso: string, tz: string) => {
  const c = clock(iso, tz);
  return c.h + c.m / 60;
};

/**
 * Placerar dagens tidsatta saker. Det som överlappar i tid läggs bredvid varandra
 * (som i Google Kalender), så två ärenden samtidigt syns båda.
 */
function layoutDay(items: Task[], tz: string) {
  const placed = items
    .map((task) => {
      const startH = hourOf(task.start_at!, tz);
      const endH = Math.max(task.end_at ? hourOf(task.end_at, tz) : startH + 0.5, startH + 0.25);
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
function DayColumn({ children, onPick, today }: { children: React.ReactNode; onPick: (hour: number) => void; today?: boolean }) {
  return (
    <div
      className={`relative cursor-pointer border-l border-line ${today ? "bg-subtle/50" : ""}`}
      title="Klicka för att lägga in något här"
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
  const tz = useTimeZone();
  const tone = done
    ? "border-transparent bg-subtle text-muted"
    : task.is_event
      ? "border-transparent bg-primary-200/70"
      : "border-primary-200 bg-primary-soft";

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
            {clock(task.start_at, tz).label}
            {task.end_at && `–${clock(task.end_at, tz).label}`}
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
  locale,
  onClose,
}: {
  draft: Draft;
  days: Day[];
  projects: ProjectOption[];
  demo: boolean;
  locale: Locale;
  onClose: () => void;
}) {
  const tz = useTimeZone();
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(draft.date);
  const [start, setStart] = useState(draft.start);
  const [end, setEnd] = useState(draft.end);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // "Nytt" skapar ett ärende, "Befintligt" lägger in en snabbuppgift eller ett ärende som redan finns
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [items, setItems] = useState<PlannableItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<PlannableItem | null>(null);

  function chooseMode(next: "new" | "existing") {
    setMode(next);
    setError(null);
    if (next === "existing" && items === null) {
      getPlannable().then((res) => {
        setItems(res.items);
        setLoadError(res.error ?? null);
      });
    }
  }
  const q = query.trim().toLowerCase();
  const shown = (items ?? []).filter((i) => !q || `${i.key ?? ""} ${i.title} ${i.project ?? ""}`.toLowerCase().includes(q));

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
          if (mode === "existing") {
            if (!picked) return setError(t(locale, "Välj vilket ärende som ska läggas in."));
            const chosen = picked;
            startTransition(async () => {
              const res = await scheduleExisting({
                kind: chosen.kind,
                id: chosen.id,
                date,
                start_at: zonedToUtc(date, start, tz),
                end_at: zonedToUtc(date, end, tz),
              });
              if (res.error) return setError(res.error);
              dialog.current?.close();
            });
            return;
          }
          startTransition(async () => {
            const res = await createPlannedTask({
              title: String(f.get("title") ?? ""),
              projectId: (f.get("project") as string) || null,
              date,
              start_at: zonedToUtc(date, start, tz),
              end_at: zonedToUtc(date, end, tz),
              todoId: draft.todo?.id,
            });
            if (res.error) return setError(res.error);
            dialog.current?.close();
          });
        }}
      >
        <div className="flex items-start justify-between">
          <h2 id="new-task-title" className="font-display text-lg font-medium">
            {t(locale, "Lägg in ärende")}
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Stäng" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-subtle p-1" role="tablist" aria-label={t(locale, "Lägg in ärende")}>
          {(["new", "existing"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => chooseMode(m)}
              className={`rounded-md py-1.5 text-sm ${mode === m ? "bg-surface font-medium text-ink shadow-sm" : "text-ink-2 hover:text-ink"}`}
            >
              {t(locale, m === "new" ? "Nytt" : "Befintligt")}
            </button>
          ))}
        </div>

        {mode === "new" ? (
          <>
        <label className="mt-4 block">
          <span className="block text-xs text-ink-2">Vad ska göras?</span>
          <input name="title" required defaultValue={draft.todo?.title} className="mt-1 w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary" />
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

          </>
        ) : (
          <div className="mt-4">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(locale, "Sök snabbuppgift eller ärende")}
              aria-label={t(locale, "Sök snabbuppgift eller ärende")}
              className="w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
            />
            <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-line" role="listbox" aria-label={t(locale, "Befintliga ärenden")}>
              {items === null && !loadError && <p className="px-3 py-3 text-sm text-muted">{t(locale, "Hämtar …")}</p>}
              {loadError && <p className="px-3 py-3 text-sm text-epic-red-fg">{loadError}</p>}
              {items !== null && !loadError && shown.length === 0 && <p className="px-3 py-3 text-sm text-muted">{t(locale, "Inget att välja.")}</p>}
              {shown.map((i) => (
                <button
                  key={`${i.kind}-${i.id}`}
                  type="button"
                  role="option"
                  aria-selected={picked?.id === i.id}
                  onClick={() => setPicked(i)}
                  className={`flex w-full items-baseline gap-2 border-b border-line/70 px-3 py-2 text-left text-sm last:border-b-0 hover:bg-subtle ${picked?.id === i.id ? "bg-primary-soft text-primary" : ""}`}
                >
                  <span className="min-w-0 flex-1 truncate">{i.title}</span>
                  <span className="shrink-0 text-xs text-muted">{i.kind === "todo" ? t(locale, "Snabbuppgift") : (i.key ?? i.project ?? "")}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4">
          <span className="block text-xs text-ink-2">Dag</span>
          <div className="mt-1 grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="Dag">
            {days.map((d) => (
              <button
                key={d.iso}
                type="button"
                role="radio"
                aria-checked={date === d.iso}
                onClick={() => setDate(d.iso)}
                className={`rounded-lg border py-1.5 text-center ${date === d.iso ? "border-primary bg-primary-soft text-primary" : "border-line text-ink-2 hover:bg-subtle"}`}
              >
                <div className="text-[11px] uppercase tracking-wider">{d.name}</div>
                <div className="text-sm font-medium">{d.dayOfMonth}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <span className="block text-xs text-ink-2">Tid</span>
          <div className="mt-1 flex items-center gap-2">
            <input type="time" step={900} min="08:00" max="18:00" required value={start} onChange={(e) => { const len = Math.max(15, toMin(end) - toMin(start)); setStart(e.target.value); setEnd(fromMin(Math.min(18 * 60, toMin(e.target.value) + len))); }} aria-label="Starttid" className="rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
            <span className="text-muted">–</span>
            <input type="time" step={900} min="08:00" max="18:00" required value={end} onChange={(e) => setEnd(e.target.value)} aria-label="Sluttid" className="rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
          </div>
        </div>

        {error && (
          <Notice tone="error" className="mt-3">{error}</Notice>
        )}
        {demo && <p className="mt-3 text-xs text-muted">Demoläge – ärendet sparas inte.</p>}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            Avbryt
          </button>
          <button aria-busy={pending} type="submit" disabled={pending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
            {pending ? "Sparar…" : "Lägg till"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <div className="fade-in fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={label} className="dialog fixed left-1/2 top-24 z-50 w-full max-w-sm -translate-x-1/2 rounded-xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-medium">{label}</h2>
          <button type="button" onClick={onClose} aria-label="Stäng" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}

/** Första frågan när man klickar i kalendern: ärende eller möte? */
function ChooseKind({ draft, onPick, onClose }: { draft: Draft; onPick: (kind: "task" | "meeting") => void; onClose: () => void }) {
  const opt = "flex items-center gap-3 rounded-lg border border-line px-4 py-3 text-left hover:border-line-strong hover:bg-subtle";
  return (
    <Modal label="Vad vill du lägga in?" onClose={onClose}>
      <p className="mt-1 text-sm text-muted">Kl. {draft.start}</p>
      <div className="mt-4 grid gap-2">
        <button type="button" autoFocus onClick={() => onPick("task")} className={opt}>
          <CalendarCheck size={18} className="text-ink-2" />
          <span>
            <span className="block font-medium">Ärende</span>
            <span className="block text-xs text-muted">Något du ska göra, med tid i kalendern</span>
          </span>
        </button>
        <button type="button" onClick={() => onPick("meeting")} className={opt}>
          <Video size={18} className="text-ink-2" />
          <span>
            <span className="block font-medium">Möte</span>
            <span className="block text-xs text-muted">Bjud in andra via Google Kalender</span>
          </span>
        </button>
      </div>
    </Modal>
  );
}

/** Vid ikryssning av något som inte ligger på idag: på vilken dag ska tiden rapporteras? */
function RegisterDayDialog({ task, todayISO, onPick, onClose }: { task: Task; todayISO: string; onPick: (date: string) => void; onClose: () => void }) {
  const fmt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" });
  const planned = task.scheduled_date!;
  return (
    <Modal label="Vilken dag ska tiden rapporteras?" onClose={onClose}>
      <p className="mt-1 text-sm text-muted">&ldquo;{task.title}&rdquo; låg på {fmt(planned)}.</p>
      <div className="mt-4 grid gap-2">
        <button type="button" autoFocus onClick={() => onPick(todayISO)} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-white hover:bg-primary-hover">
          Idag ({fmt(todayISO)})
        </button>
        <button type="button" onClick={() => onPick(planned)} className="rounded-lg border border-line px-4 py-2.5 text-sm hover:bg-subtle">
          Den dag det låg ({fmt(planned)})
        </button>
      </div>
    </Modal>
  );
}
