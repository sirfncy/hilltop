"use client";

import { onRadioGroupKeyDown, useRadioGroup } from "@/lib/hooks/useRadioGroup";
import { notifyTimeSaved } from "@/lib/timeSaved";
import { Segmented } from "@/components/Segmented";
import { LinkSpinner } from "@/components/Spinner";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { CalendarCheck, ChevronLeft, ChevronRight, Video, X } from "lucide-react";
import type { InboxTodo } from "@/lib/data/inbox";
import { PageHeader } from "@/components/PageHeader";
import { createPlannedTask, getPlannable, loadWeekEvents, resizePlannedTask, scheduleExisting, setPlannerDone, type PlannableItem } from "@/lib/actions/planner";
import { reloadIfStaleVersion } from "@/lib/staleVersion";
import type { Person, Task } from "@/lib/types";
import { ABSENCE_LABEL, ABSENCE_STYLE, type Absence } from "@/lib/absence";
import { MeetingDialog } from "./MeetingDialog";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { clockInTz, todayInTz, zonedToUtc } from "@/lib/timezone";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { useT } from "@/components/LocaleProvider";
import { actionErrorText, safeAction } from "@/lib/safeAction";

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
type Draft = {
  date: string;
  start: string;
  end: string;
  todo?: InboxTodo;
  /** Befintligt Google-möte som öppnats för redigering */
  eventId?: string;
  title?: string;
};

/** Google-händelsens id ur kalenderkortets id ("gcal-<id>" eller "gcal-<id>@<datum>"). Demo: kortets eget id. */
const eventIdOf = (t: Task) => (t.id.startsWith("gcal-") ? t.id.slice(5).split("@")[0] : t.id);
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

/**
 * Tidigaste tid (minuter efter midnatt) som går att lägga in något på en dag: hela dagen för
 * kommande dagar (0), pågående kvart idag, ingenting (Infinity) för dagar som har passerat.
 * Uppdateras varje halvminut. null innan klockan är läst (första renderingen).
 */
function useEarliest() {
  const tz = useTimeZone();
  const [now, setNow] = useState<{ date: string; min: number } | null>(null);
  useEffect(() => {
    const tick = () => setNow({ date: todayInTz(tz), min: toMin(clockInTz(new Date(), tz)) });
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, [tz]);
  return (date: string) => {
    if (!now || date > now.date) return 0;
    if (date < now.date) return Infinity;
    return Math.floor(now.min / 15) * 15;
  };
}
/** "08:45" → 8,75 */
const toHours = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h + m / 60;
};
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
  tasks: ownTasks,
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
  const tr = useT();
  // Händelser från Google Kalender hämtas här i webbläsaren, efter att veckan visats. Då kan sidan förhämtas när
  // man för musen över menyn utan att kalendern blir gammal. Hämtas igen när veckan byts och när servern skickat
  // nya uppgifter (t.ex. efter att du bockat av ett möte). Senaste listan visas tills den nya kommit.
  const weekStartISO = days[0]?.iso ?? "";
  const [events, setEvents] = useState<Task[] | null>(null);
  useEffect(() => {
    if (demo || !weekStartISO) return;
    let active = true;
    loadWeekEvents(weekStartISO)
      .then((list) => active && setEvents(list))
      .catch((e) => reloadIfStaleVersion(e));
    return () => {
      active = false;
    };
  }, [weekStartISO, ownTasks, demo]);
  const tasks = useMemo(() => (events?.length ? [...ownTasks, ...events] : ownTasks), [ownTasks, events]);
  const [meeting, setMeeting] = useState<Draft | null>(null);
  const [chooser, setChooser] = useState<Draft | null>(null);
  // Mötesdialogens tid styr markeringen i kalendern
  const moveMeeting = useCallback((t: { date: string; start: string; end: string }) => {
    setMeeting((m) => (m && (m.date !== t.date || m.start !== t.start || m.end !== t.end) ? { ...m, ...t } : m));
  }, []);
  const [ask, setAsk] = useState<Pending | null>(null);
  // Bockar som ändrats här men inte hunnit komma tillbaka från servern
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  // Sluttider man dragit till här (ISO), tills sidans data kommit tillbaka från servern
  const [ends, setEnds] = useState<Record<string, string>>({});
  const [resizing, setResizing] = useState<{ id: string; date: string; startH: number; endH: number; moved: boolean } | null>(null);
  const [prevOwn, setPrevOwn] = useState(ownTasks);
  const [prevEvents, setPrevEvents] = useState(events);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // Den markerade tiden ligger kvar i kalendern medan man väljer vad som ska läggas in
  const selection = chooser ?? meeting ?? (draft && !draft.todo ? draft : null);
  const earliest = useEarliest();
  const [, startTransition] = useTransition();
  // Mobil: en dag i taget – idag om den finns i veckan, annars måndag
  const [mobileDay, setMobileDay] = useState(() => (days.some((d) => d.iso === todayISO) ? todayISO : days[0]?.iso));
  const shownDay = days.some((d) => d.iso === mobileDay) ? mobileDay : days[0]?.iso;
  /** Döljer alla dagar utom den valda på små skärmar */
  const onlyOnMobile = (iso: string) => (iso === shownDay ? "" : "max-md:hidden");

  // Bockar som servern bekräftat glöms: egna uppgifter när sidans data kommer, möten när kalendern hämtats om
  const isEvent = (id: string) => id.startsWith("gcal-");
  if (ownTasks !== prevOwn) {
    setPrevOwn(ownTasks);
    setEnds({});
    setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([id]) => isEvent(id))));
  }
  if (events !== prevEvents) {
    setPrevEvents(events);
    setOverrides((o) => Object.fromEntries(Object.entries(o).filter(([id]) => !isEvent(id))));
  }

  const isDone = (t: Task) => overrides[t.id] ?? t.status === "done";

  /** Sparar en ny sluttid på ett eget inplanerat ärende. Går det fel hoppar kortet tillbaka. */
  function saveEnd(id: string, endISO: string, from: string | null) {
    if (endISO === from) return;
    setEnds((e) => ({ ...e, [id]: endISO }));
    setError(null);
    startTransition(async () => {
      const res = await safeAction(resizePlannedTask(id, endISO));
      if (res.error) {
        setEnds((e) => Object.fromEntries(Object.entries(e).filter(([key]) => key !== id)));
        setError(res.error);
      }
    });
  }
  /** Klar med att ändra längden (släppt musen eller Shift): spara den nya sluttiden. */
  function finishResize(id: string) {
    if (resizing?.id !== id) return;
    setResizing(null);
    // Bara ett klick: rör inget (ett ärende som slutar efter 18 skulle annars kortas)
    if (!resizing.moved) return;
    // Kortet visar redan den nya tiden – jämför med den som gällde innan
    saveEnd(id, zonedToUtc(resizing.date, toTime(resizing.endH), tz), ends[id] ?? tasks.find((x) => x.id === id)?.end_at ?? null);
  }
  /** Shift + pil upp/ned: en kvart kortare eller längre, samma steg som när man drar. */
  function resizeByKey(e: React.KeyboardEvent, id: string, date: string, startH: number, endH: number) {
    if (e.key === "Escape" && resizing?.id === id) {
      e.preventDefault();
      return setResizing(null);
    }
    if (!e.shiftKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const now = resizing?.id === id ? resizing.endH : Math.min(endH, END_HOUR);
    const step = e.key === "ArrowDown" ? Math.floor(now * 4 + 0.001) + 1 : Math.ceil(now * 4 - 0.001) - 1;
    const next = Math.min(Math.max(step / 4, startH + 0.25), END_HOUR);
    if (next !== now) setResizing({ id, date, startH, endH: next, moved: true });
  }
  /** Tiden som ska visas: det man drar just nu, annars det man nyss sparat, annars serverns. */
  const withEnd = (task: Task): Task => {
    if (resizing?.id === task.id && resizing.moved) return { ...task, end_at: zonedToUtc(resizing.date, toTime(resizing.endH), tz) };
    return ends[task.id] ? { ...task, end_at: ends[task.id] } : task;
  };

  function toggle(t: Task, done: boolean, registerDate?: string) {
    setOverrides((o) => ({ ...o, [t.id]: done }));
    setError(null);
    if (demo) return; // demoläge: bara på skärmen
    startTransition(async () => {
      const res = await safeAction(setPlannerDone(
        t.source === "calendar" && t.id.startsWith("gcal-")
          ? {
              kind: "event",
              // Heldag över flera dagar har "@datum" efter händelsens id
              eventId: t.id.slice(5).split("@")[0],
              title: t.title,
              date: t.scheduled_date ?? todayISO,
              start_at: t.start_at,
              end_at: t.end_at,
            }
          : { kind: "task", taskId: t.id },
        done,
        registerDate,
      ));
      if (res.error) {
        setOverrides((o) => ({ ...o, [t.id]: !done }));
        setError(res.error);
      } else if (done) {
        notifyTimeSaved(registerDate ?? t.scheduled_date ?? todayISO);
      }
    });
  }

  // Bockas något av som inte låg på dagens datum frågar vi vilken dag tiden ska rapporteras på
  const onToggle = (t: Task, d: boolean) => {
    if (d && t.scheduled_date && t.scheduled_date !== todayISO) setAsk({ task: t });
    else toggle(t, d);
  };
  // Möten med tid öppnas för redigering när man klickar på dem (inte på kryssrutan)
  const openMeeting = (t: Task) => {
    if (!t.start_at || !t.end_at) return;
    setMeeting({
      date: t.scheduled_date ?? todayISO,
      start: clock(t.start_at, tz).label,
      end: clock(t.end_at, tz).label,
      eventId: eventIdOf(t),
      title: t.title,
    });
  };
  const card = (t: Task, timed = false, short = false, resizable = false) => (
    <TaskCard
      key={t.id}
      task={t}
      done={isDone(t)}
      timed={timed}
      short={short}
      resizable={resizable}
      onToggle={(d) => onToggle(t, d)}
      onOpen={t.is_event && t.start_at ? () => openMeeting(t) : undefined}
    />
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
              <Link href={`/veckoplan?v=${prevWeek}`} aria-label={tr("Föregående vecka")} className="inline-grid size-[34px] place-items-center rounded-md text-ink-2 hover:bg-subtle hover:text-ink">
                <LinkSpinner size={18}>
                  <ChevronLeft size={18} />
                </LinkSpinner>
              </Link>
              <Link
                href="/veckoplan"
                aria-current={isCurrentWeek ? "page" : undefined}
                className={`inline-flex h-[34px] items-center rounded-md px-2.5 text-sm hover:bg-subtle ${isCurrentWeek ? "text-muted" : "text-ink-2 hover:text-ink"}`}
              >
                <LinkSpinner size={14}>{tr("Idag")}</LinkSpinner>
              </Link>
              <Link href={`/veckoplan?v=${nextWeek}`} aria-label={tr("Nästa vecka")} className="inline-grid size-[34px] place-items-center rounded-md text-ink-2 hover:bg-subtle hover:text-ink">
                <LinkSpinner size={18}>
                  <ChevronRight size={18} />
                </LinkSpinner>
              </Link>
            </div>
          </>
        }
      />

      {meeting && (
        <MeetingDialog
          key={meeting.eventId ?? "new"}
          eventId={meeting.eventId}
          defaultTitle={meeting.title}
          people={people}
          defaultDate={meeting.date}
          defaultStart={meeting.start}
          defaultEnd={meeting.end}
          onTimeChange={moveMeeting}
          onClose={() => setMeeting(null)}
        />
      )}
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
          locale={locale}
          onPick={(date) => {
            const t = ask.task;
            setAsk(null);
            toggle(t, true, date);
          }}
          onClose={() => setAsk(null)}
        />
      )}

      {error && (
        <Notice tone="error" className="mb-3">{error}</Notice>
      )}

      {/* Mobil: välj dag – kalendern visar en dag i taget */}
      <div role="tablist" aria-label={tr("Dag")} className="mb-3 grid grid-cols-5 gap-1 rounded-xl border border-line bg-surface p-1 md:hidden">
        {days.map((d) => {
          const selected = d.iso === shownDay;
          const isToday = d.iso === todayISO;
          return (
            <button
              key={d.iso}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setMobileDay(d.iso)}
              className={`flex flex-col items-center rounded-lg py-1.5 transition-colors ${selected ? "bg-primary-soft text-primary" : "text-ink-2 hover:bg-subtle"}`}
            >
              <span className="text-xs first-letter:uppercase">{d.name.slice(0, 3)}</span>
              <span className={`text-base ${selected || isToday ? "font-semibold" : "font-medium"} ${isToday && !selected ? "text-primary" : ""}`}>{d.dayOfMonth}</span>
            </button>
          );
        })}
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        {/* Veckogrid */}
        <div className="min-w-0 flex-1 overflow-auto rounded-xl border border-line bg-surface">
          <div className="grid grid-cols-[48px_1fr] md:grid-cols-[56px_repeat(5,1fr)]">
            {/* Rubrikrad */}
            <div className="sticky top-0 z-10 border-b border-line bg-surface" />
            {days.map((d) => {
              const isToday = d.iso === todayISO;
              return (
                <div
                  key={d.iso}
                  className={`sticky top-0 z-10 border-b border-l border-line px-3 py-2 ${isToday ? "bg-subtle" : "bg-surface"} ${onlyOnMobile(d.iso)}`}
                >
                  <div className="text-xs first-letter:uppercase text-muted">{d.name}</div>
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
                  <div key={d.iso} className={`min-h-10 space-y-1.5 border-b border-l border-line p-2 ${onlyOnMobile(d.iso)}`}>
                    {absenceOn(d.iso).map((a) => (
                      <div key={a.id} className={`rounded-md px-2 py-1 text-xs font-medium ${ABSENCE_STYLE[a.kind]} ${a.status === "pending" ? "opacity-70" : ""}`}>
                        {tr(ABSENCE_LABEL[a.kind])}
                        {a.hours_per_day ? ` · ${a.hours_per_day} h` : ""}
                        {a.status === "pending" ? ` (${tr("väntar")})` : ""}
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
              <DayColumn key={d.iso} className={onlyOnMobile(d.iso)} locale={locale} today={d.iso === todayISO} selected={selection?.date === d.iso ? selection : null} minHour={earliest(d.iso) / 60} onPick={(from, to) => setChooser({ date: d.iso, start: toTime(from), end: toTime(to) })}>
                {layoutDay(tasks.filter((t) => t.scheduled_date === d.iso && t.start_at).map(withEnd), tz).map(({ task: t, startH, endH, col, cols }) => {
                  // Håll blocket inom rutnätet: tidiga möten hamnade annars bakom rubriken och sena nedanför sista timmen
                  const from = Math.min(Math.max(startH, START_HOUR), END_HOUR - 0.5);
                  const to = endH < startH ? END_HOUR : Math.min(Math.max(endH, from), END_HOUR);
                  const top = (from - START_HOUR) * HOUR_PX;
                  const height = Math.max((to - from) * HOUR_PX, 24);
                  const canResize = !t.is_event && !isEvent(t.id) && startH >= START_HOUR;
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
                      data-card
                      onClick={(e) => e.stopPropagation()}
                      // Kortets kryssruta har fokus: Shift + pil ändrar längden, och den sparas när Shift släpps
                      onKeyDown={canResize && endH > startH ? (e) => resizeByKey(e, t.id, d.iso, startH, endH) : undefined}
                      onKeyUp={(e) => e.key === "Shift" && finishResize(t.id)}
                      onBlur={() => finishResize(t.id)}
                    >
                      {card(t, true, endH - startH < 0.75, canResize)}
                      {/* Egna ärenden: dra i nederkanten för att göra tiden längre eller kortare (i kvartar) */}
                      {canResize && (
                        <div
                          title={tr("Dra för att ändra tiden, eller Shift + pil upp/ned")}
                          className="group/resize absolute inset-x-0.5 -bottom-1 z-10 flex h-2.5 cursor-ns-resize touch-none items-center justify-center"
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.preventDefault();
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            setResizing({ id: t.id, date: d.iso, startH, endH: Math.min(endH, END_HOUR), moved: false });
                          }}
                          onPointerMove={(e) => {
                            if (resizing?.id !== t.id) return;
                            const day = e.currentTarget.closest("[data-day]");
                            if (!day) return;
                            const y = e.clientY - day.getBoundingClientRect().top;
                            const at = START_HOUR + Math.round(y / (HOUR_PX * 0.25)) * 0.25;
                            const next = Math.min(Math.max(at, resizing.startH + 0.25), END_HOUR);
                            if (next !== resizing.endH) setResizing({ ...resizing, endH: next, moved: true });
                          }}
                          onPointerUp={() => finishResize(t.id)}
                          onPointerCancel={() => setResizing(null)}
                        >
                          <span className={`h-[3px] w-6 rounded-full bg-primary transition-opacity ${resizing?.id === t.id ? "opacity-100" : "opacity-0 group-hover/resize:opacity-70"}`} aria-hidden />
                        </div>
                      )}
                      {resizing?.id === t.id && (
                        <span className="pointer-events-none absolute -bottom-5 right-1 z-20 rounded bg-ink px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-surface" aria-hidden>
                          {toTime(startH)}–{toTime(resizing.endH)}
                        </span>
                      )}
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

/** En kvart i timmar – minsta tid man kan lägga in. */
const QUARTER = 0.25;

/**
 * En dag i tidsrutnätet. Tryck på tom yta väljer en kvart; håll inne och dra för att göra tiden längre
 * (uppåt eller nedåt, i kvartar). När man släpper får man välja vad som ska läggas in.
 */
function DayColumn({
  children,
  onPick,
  selected,
  minHour = 0,
  today,
  locale,
  className = "",
}: {
  children: React.ReactNode;
  onPick: (from: number, to: number) => void;
  selected?: { start: string; end: string } | null;
  /** Tid som redan har passerat går inte att välja (Infinity = hela dagen) */
  minHour?: number;
  today?: boolean;
  locale: Locale;
  className?: string;
}) {
  const first = Math.max(START_HOUR, minHour);
  const [drag, setDrag] = useState<{ anchor: number; from: number; to: number } | null>(null);
  const quarterAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const q = START_HOUR + Math.floor(y / (HOUR_PX * QUARTER)) * QUARTER;
    return Math.min(Math.max(q, first), END_HOUR - QUARTER);
  };
  // Det man drar just nu, annars tiden man valt (ligger kvar medan dialogen är öppen)
  const shown = drag ?? (selected ? { from: toHours(selected.start), to: toHours(selected.end) } : null);
  const span = (anchor: number, at: number) => (at >= anchor ? { from: anchor, to: at + QUARTER } : { from: at, to: anchor + QUARTER });

  return (
    <div
      data-day
      className={`relative cursor-pointer select-none border-l border-line ${today ? "bg-subtle/50" : ""} ${className}`}
      title={t(locale, "Klicka eller dra för att lägga in något här")}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest("[data-card]") || first >= END_HOUR) return;
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        if (START_HOUR + y / HOUR_PX < first) return; // passerad tid
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const at = quarterAt(e);
        setDrag({ anchor: at, from: at, to: at + QUARTER });
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const next = span(drag.anchor, quarterAt(e));
        if (next.from !== drag.from || next.to !== drag.to) setDrag({ ...drag, ...next });
      }}
      onPointerUp={() => {
        if (!drag) return;
        setDrag(null);
        onPick(drag.from, drag.to);
      }}
      onPointerCancel={() => setDrag(null)}
    >
      {Array.from({ length: END_HOUR - START_HOUR }, (_, i) => (
        <div key={i} className="border-b border-line/70" style={{ height: HOUR_PX }}>
          {[0, 0.25, 0.5, 0.75].map((part) => {
            const at = START_HOUR + i + part;
            const label = toTime(at);
            // Varje kvart är en knapp för tangentbord och skärmläsare. Bara första är ett Tab-stopp per dag;
            // pil upp/ner flyttar mellan kvartarna. Musen hanteras av dagen ovan (tryck och dra).
            return (
              <button
                key={part}
                type="button"
                data-slot
                tabIndex={i === 0 && part === 0 ? 0 : -1}
                disabled={at < first}
                aria-label={`${t(locale, "Lägg in något kl.")} ${label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (e.detail === 0) onPick(at, at + QUARTER); // bara tangentbord – klick med musen sköts av dagen
                }}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                  e.preventDefault();
                  const slots = [...(e.currentTarget.closest("[data-day]")?.querySelectorAll<HTMLButtonElement>("[data-slot]") ?? [])];
                  const next = slots[slots.indexOf(e.currentTarget) + (e.key === "ArrowDown" ? 1 : -1)];
                  next?.focus();
                }}
                className={`block h-1/4 w-full cursor-pointer outline-none hover:bg-subtle/60 disabled:cursor-not-allowed disabled:hover:bg-transparent focus-visible:bg-primary-soft focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus ${part === 0.25 ? "border-b border-dashed border-line/50" : ""}`}
              />
            );
          })}
        </div>
      ))}
      {first > START_HOUR && (
        <div
          aria-hidden
          title={t(locale, "Tiden har redan passerat")}
          className="pointer-events-none absolute inset-x-0 top-0 bg-[repeating-linear-gradient(135deg,var(--color-line-strong)_0_1px,transparent_1px_7px)] opacity-70"
          style={{ height: (Math.min(first, END_HOUR) - START_HOUR) * HOUR_PX }}
        />
      )}
      {shown && (
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-x-1 z-10 flex rounded-md border border-primary bg-primary-soft px-1.5 text-[10px] font-medium leading-none text-primary ${shown.to - shown.from <= QUARTER ? "items-center" : "items-start pt-1"}`}
          style={{ top: (shown.from - START_HOUR) * HOUR_PX + 1, height: (shown.to - shown.from) * HOUR_PX - 2 }}
        >
          {toTime(shown.from)}–{toTime(shown.to)}
        </div>
      )}
      {children}
    </div>
  );
}

function TaskCard({
  task,
  done,
  timed,
  short,
  resizable = false,
  onToggle,
  onOpen,
}: {
  task: Task;
  done: boolean;
  timed?: boolean;
  short?: boolean;
  /** Längden går att ändra med Shift + pil upp/ned när kryssrutan har fokus */
  resizable?: boolean;
  onToggle: (done: boolean) => void;
  /** Möten: klick på kortet (utom kryssrutan) öppnar mötet */
  onOpen?: () => void;
}) {
  const tz = useTimeZone();
  const tr = useT();
  const tone = done
    ? "border-transparent bg-subtle text-muted"
    : task.is_event
      ? "border-transparent bg-primary-200/70"
      : "border-primary-200 bg-primary-soft";

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        if (onOpen && !(e.target as HTMLElement).closest("input")) onOpen();
      }}
      onKeyDown={(e) => {
        if (onOpen && (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
          e.preventDefault();
          onOpen();
        }
      }}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      aria-label={onOpen ? tr("Öppna mötet {title}", { title: task.title }) : undefined}
      className={`flex ${onOpen ? "cursor-pointer outline-none hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-primary" : "cursor-default"} gap-1.5 overflow-hidden rounded-md border px-1.5 text-xs ${short ? "h-full items-center" : timed ? "h-full items-start py-1" : "items-start py-1.5"} ${tone}`}
    >
      <input
        type="checkbox"
        checked={done}
        onChange={(e) => onToggle(e.target.checked)}
        className={`size-3.5! shrink-0 cursor-pointer accent-primary ${short ? "" : "mt-px"}`}
        aria-label={tr("{title} klar", { title: task.title })}
        aria-keyshortcuts={resizable ? "Shift+ArrowUp Shift+ArrowDown" : undefined}
        title={resizable ? tr("Shift + pil upp/ned ändrar längden") : undefined}
      />
      <div className="min-w-0" title={task.title}>
        <div className={`leading-snug ${short ? "truncate" : ""} ${done ? "line-through" : "font-medium"}`}>
          {task.key && !task.is_event && <span className="mr-1 font-normal text-muted">{task.key}</span>}
          {task.title}
        </div>
        {timed && !short && task.start_at && (
          <div className="mt-0.5 text-[11px] text-muted">
            {clock(task.start_at, tz).label}
            {task.end_at && `–${clock(task.end_at, tz).label}`}
            {task.source !== "manual" && ` · ${tr(SOURCE_LABEL[task.source])}`}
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
  const radios = useRef<HTMLDivElement>(null);
  useRadioGroup(radios);
  const tz = useTimeZone();
  const earliest = useEarliest();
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
      }).catch((e) => {
        setItems([]);
        setLoadError(actionErrorText(e));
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
      className="m-auto w-full max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:scrim-dim"
    >
      <form
        className="p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          if (toMin(start) < earliest(date)) return setError(t(locale, "Tiden har redan passerat. Välj en senare tid."));
          if (mode === "existing") {
            if (!picked) return setError(t(locale, "Välj vilket ärende som ska läggas in."));
            const chosen = picked;
            startTransition(async () => {
              const res = await safeAction(scheduleExisting({
                kind: chosen.kind,
                id: chosen.id,
                date,
                start_at: zonedToUtc(date, start, tz),
                end_at: zonedToUtc(date, end, tz),
              }));
              if (res.error) return setError(res.error);
              dialog.current?.close();
            });
            return;
          }
          startTransition(async () => {
            const res = await safeAction(createPlannedTask({
              title: String(f.get("title") ?? ""),
              projectId: (f.get("project") as string) || null,
              date,
              start_at: zonedToUtc(date, start, tz),
              end_at: zonedToUtc(date, end, tz),
              todoId: draft.todo?.id,
            }));
            if (res.error) return setError(res.error);
            dialog.current?.close();
          });
        }}
      >
        <div className="flex items-start justify-between">
          <h2 id="new-task-title" className="font-display text-lg font-medium">
            {t(locale, "Lägg in ärende")}
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={t(locale, "Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>

        <Segmented
          label={t(locale, "Lägg in ärende")}
          fill
          className="mt-5"
          value={mode}
          onChange={chooseMode}
          options={[
            { value: "new", label: t(locale, "Nytt") },
            { value: "existing", label: t(locale, "Befintligt") },
          ]}
        />

        {mode === "new" ? (
          <>
        <label className="mt-4 block">
          <span className="block text-xs text-ink-2">{t(locale, "Vad ska göras?")}</span>
          <input name="title" required defaultValue={draft.todo?.title} className="mt-1 w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary" />
        </label>

        <label className="mt-4 block">
          <span className="block text-xs text-ink-2">{t(locale, "Kund")}</span>
          <select name="project" defaultValue="" className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary">
            <option value="">{t(locale, "Inget projekt")}</option>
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
          <span className="block text-xs text-ink-2">{t(locale, "Dag")}</span>
          <div className="mt-1 grid grid-cols-5 gap-1.5" ref={radios} onKeyDown={onRadioGroupKeyDown} role="radiogroup" aria-label={t(locale, "Dag")}>
            {days.map((d) => (
              <button
                key={d.iso}
                type="button"
                role="radio"
                aria-checked={date === d.iso}
                disabled={earliest(d.iso) === Infinity}
                onClick={() => setDate(d.iso)}
                className={`rounded-lg border py-1.5 text-center disabled:cursor-not-allowed disabled:opacity-40 ${date === d.iso ? "border-primary bg-primary-soft text-primary" : "border-line text-ink-2 hover:bg-subtle"}`}
              >
                <div className="text-xs first-letter:uppercase">{d.name}</div>
                <div className="text-sm font-medium">{d.dayOfMonth}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <span className="block text-xs text-ink-2">{t(locale, "Tid")}</span>
          <div className="mt-1 flex items-center gap-2">
            <input type="time" step={900} min="08:00" max="18:00" required value={start} onChange={(e) => { const len = Math.max(15, toMin(end) - toMin(start)); setStart(e.target.value); setEnd(fromMin(Math.min(18 * 60, toMin(e.target.value) + len))); }} aria-label={t(locale, "Starttid")} className="rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
            <span className="text-muted">–</span>
            <input type="time" step={900} min="08:00" max="18:00" required value={end} onChange={(e) => setEnd(e.target.value)} aria-label={t(locale, "Sluttid")} className="rounded-lg border border-line px-3 py-1.5 outline-none focus:border-primary" />
          </div>
        </div>

        {error && (
          <Notice tone="error" className="mt-3">{error}</Notice>
        )}
        {demo && <p className="mt-3 text-xs text-muted">{t(locale, "Demoläge – ärendet sparas inte.")}</p>}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            {t(locale, "Avbryt")}
          </button>
          <button aria-busy={pending} type="submit" disabled={pending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
            {pending ? t(locale, "Sparar…") : t(locale, "Lägg till")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const tr = useT();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, onClose); // Esc stänger, Tab stannar i rutan
  return (
    <>
      <div className="fade-in fixed inset-0 z-40 scrim-dim" onClick={onClose} aria-hidden />
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="dialog fixed left-1/2 top-24 z-50 w-full max-w-sm -translate-x-1/2 rounded-xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-medium">{label}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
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
  const tr = useT();
  const opt = "flex items-center gap-3 rounded-lg border border-line px-4 py-3 text-left hover:border-line-strong hover:bg-subtle";
  return (
    <Modal label={tr("Vad vill du lägga in?")} onClose={onClose}>
      <p className="mt-1 text-sm text-muted">{tr("Kl. {time}", { time: `${draft.start}–${draft.end}` })}</p>
      <div className="mt-4 grid gap-2">
        <button type="button" autoFocus onClick={() => onPick("task")} className={opt}>
          <CalendarCheck size={18} className="text-ink-2" />
          <span>
            <span className="block font-medium">{tr("Ärende")}</span>
            <span className="block text-xs text-muted">{tr("Något du ska göra, med tid i kalendern")}</span>
          </span>
        </button>
        <button type="button" onClick={() => onPick("meeting")} className={opt}>
          <Video size={18} className="text-ink-2" />
          <span>
            <span className="block font-medium">{tr("Möte")}</span>
            <span className="block text-xs text-muted">{tr("Bjud in andra via Google Kalender")}</span>
          </span>
        </button>
      </div>
    </Modal>
  );
}

/** Vid ikryssning av något som inte ligger på idag: på vilken dag ska tiden rapporteras? */
function RegisterDayDialog({ task, todayISO, locale, onPick, onClose }: { task: Task; todayISO: string; locale: Locale; onPick: (date: string) => void; onClose: () => void }) {
  const fmt = (iso: string) => {
    const s = new Date(`${iso}T12:00:00`).toLocaleDateString(dateLocale(locale), { weekday: "long", day: "numeric", month: "long" });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const planned = task.scheduled_date!;
  return (
    <Modal label={t(locale, "Vilken dag ska tiden rapporteras?")} onClose={onClose}>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onPick(planned)} className="rounded-lg border border-line px-4 py-2.5 text-sm hover:bg-subtle">
          {fmt(planned)} ({t(locale, "mötesdagen")})
        </button>
        <button type="button" autoFocus onClick={() => onPick(todayISO)} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-on-primary hover:bg-primary-hover">
          {fmt(todayISO)} ({t(locale, "Idag")})
        </button>
      </div>
    </Modal>
  );
}
