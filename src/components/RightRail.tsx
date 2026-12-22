"use client";

import { notifyTimeSaved } from "@/lib/timeSaved";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, Clock, Loader2, NotebookPen, Pause, Play, Plus, Search, Sparkles, X } from "lucide-react";
import { AskHilltopPanel } from "./AskHilltop";
import { CreateMenu } from "./CreateMenu";
import { SearchMenu } from "./SearchMenu";
import { NotesPanel } from "./NotesPanel";
import { useLocale, useT } from "./LocaleProvider";
import { TimeEntryPanel } from "./LazyPanels";
import { discardTaskTimer, pauseTaskTimer, startTaskTimer, stopTaskTimer } from "@/lib/actions/tasks";
import type { QuickTimeOptions } from "@/lib/actions/quickTime";
import { OPEN_NOTE, TIMERS_CHANGED, notifyTimersChanged } from "@/lib/dockEvents";
import type { ActiveTimer, AppRole } from "@/lib/types";
import { answersInOrder, read } from "@/lib/read";
import { safeAction } from "@/lib/safeAction";
import { useConfirmClick } from "@/lib/hooks/useConfirmClick";

/* ---------- Anteckningspanelen: öppen eller stängd, sparat i webbläsaren ---------- */

const NOTES_KEY = "hilltop-anteckningar-oppen";
const notesListeners = new Set<() => void>();
const readNotesOpen = () => {
  try {
    return localStorage.getItem(NOTES_KEY) === "1";
  } catch {
    return false;
  }
};
const writeNotesOpen = (open: boolean) => {
  try {
    localStorage.setItem(NOTES_KEY, open ? "1" : "0");
  } catch {
    /* privat läge – gäller bara tills sidan laddas om */
  }
  notesListeners.forEach((l) => l());
};
const subscribeNotes = (cb: () => void) => {
  notesListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    notesListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};

/** ⌘ på Mac, annars Ctrl – för kortkommandon i tooltips. */
const subscribeNothing = () => () => {};
const useModKey = () => useSyncExternalStore(subscribeNothing, () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"), () => "Ctrl");

/** Kortkommandon med en bokstav gäller bara när man inte skriver någonstans och ingen dialog är öppen. */
function bareKey(e: KeyboardEvent, key: string) {
  if (e.key.toLowerCase() !== key || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return false;
  const el = e.target as HTMLElement | null;
  if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return false;
  return !document.querySelector('[role="dialog"]');
}

const PANEL_W = 400;

/**
 * Höger sida av appen:
 *  · en flytande verktygsrad nere till höger – Anteckningar, Sök, Tid och Skapa
 *  · anteckningspanelen som fälls ut från höger och kan visas eller döljas var du än är
 */
export function RightRail({ meId, role, customer = false, claude = false }: { meId: string; role: AppRole; customer?: boolean; claude?: boolean }) {
  if (customer) return <CustomerDock meId={meId} role={role} />;
  return <StaffRail meId={meId} role={role} claude={claude} />;
}

/**
 * Kundens verktygsrad: samma utseende som teamets, men bara Sök och Skapa –
 * kunder har inga anteckningar och ingen tidrapportering.
 */
function CustomerDock({ meId, role }: { meId: string; role: AppRole }) {
  const tr = useT();
  const locale = useLocale();
  const mod = useModKey();
  const pathname = usePathname();
  // Projektet du är i är förvalt när du skapar ett ärende
  const projectId = pathname.match(/^\/kunder\/([^/]+)/)?.[1] ?? "";
  return (
    <div className="fixed bottom-4 right-4 z-30 flex items-center gap-1 sm:bottom-5 sm:right-5 rounded-full border border-line bg-surface p-1.5 shadow-float">
      <SearchMenu
        role={role}
        locale={locale}
        customer
        trigger={(open) => (
          <DockButton label={tr("Sök")} hint={`${mod} K`} onClick={open}>
            <Search size={22} strokeWidth={1.8} />
          </DockButton>
        )}
      />
      <CreateMenu
        key={projectId}
        meId={meId}
        locale={locale}
        customer
        defaultProjectId={projectId}
        shortcut
        trigger={(open) => (
          <Tip label={tr("Skapa ärende")} hint="C">
            <button
              type="button"
              onClick={open}
              className="ml-1 inline-flex h-12 items-center gap-2 rounded-full bg-primary pl-4 pr-5 text-[15px] font-medium text-on-primary hover:bg-primary-hover"
            >
              <Plus size={20} strokeWidth={2.2} aria-hidden />
              {tr("Skapa")}
            </button>
          </Tip>
        )}
      />
    </div>
  );
}

function StaffRail({ meId, role, claude }: { meId: string; role: AppRole; claude: boolean }) {
  const tr = useT();
  const [askOpen, setAskOpen] = useState(false);
  const closeAsk = useCallback(() => setAskOpen(false), []);
  const locale = useLocale();
  const mod = useModKey();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const notesOpen = useSyncExternalStore(subscribeNotes, readNotesOpen, () => false);
  // Ett nytt objekt per begäran, så att samma anteckning kan öppnas igen
  const [requestedNote, setRequestedNote] = useState<{ id: string } | null>(null);

  // Länkar till en anteckning (?anteckning=…) öppnar panelen på sidan du är – sedan städas adressen
  const noteParam = params.get("anteckning");
  const [seenParam, setSeenParam] = useState<string | null>(null);
  if (noteParam !== seenParam) {
    setSeenParam(noteParam);
    if (noteParam) setRequestedNote({ id: noteParam });
  }
  useEffect(() => {
    if (!noteParam) return;
    writeNotesOpen(true);
    const rest = new URLSearchParams(params.toString());
    rest.delete("anteckning");
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  }, [noteParam, params, pathname, router]);

  // Sök och andra delar av appen kan be panelen öppna en anteckning
  useEffect(() => {
    const onOpen = (e: Event) => {
      writeNotesOpen(true);
      setRequestedNote({ id: (e as CustomEvent<string>).detail });
    };
    const onKey = (e: KeyboardEvent) => {
      if (!bareKey(e, "n")) return;
      e.preventDefault();
      writeNotesOpen(!readNotesOpen());
    };
    window.addEventListener(OPEN_NOTE, onOpen);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_NOTE, onOpen);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <>
      {/* Små skärmar: panelen ligger ovanpå innehållet. Stora: den tar plats bredvid. */}
      {notesOpen && <div className="fade-in fixed inset-0 z-30 scrim-dim lg:hidden" onClick={() => writeNotesOpen(false)} aria-hidden />}
      <aside
        aria-label={tr("Anteckningar")}
        inert={!notesOpen}
        style={{ ["--panel-w" as string]: `${PANEL_W}px` }}
        className={`fixed inset-y-0 right-0 z-40 w-full max-w-(--panel-w) overflow-hidden border-line bg-surface transition-[translate,width,visibility] duration-200 ease-out lg:relative lg:z-10 lg:max-w-none lg:translate-x-0 lg:shadow-none ${
          notesOpen ? "translate-x-0 border-l shadow-2xl lg:w-(--panel-w)" : "invisible translate-x-full lg:w-0"
        }`}
      >
        <div className="h-full w-full lg:w-(--panel-w)">
          <NotesPanel open={notesOpen} request={requestedNote} onClose={() => writeNotesOpen(false)} />
        </div>
      </aside>

      <div
        className={`fixed bottom-4 right-4 z-30 flex items-center gap-1 sm:bottom-5 sm:right-5 rounded-full border border-line bg-surface p-1.5 shadow-float transition-[right] duration-200 ease-out ${
          notesOpen ? "max-lg:hidden lg:right-[calc(var(--panel-w)+1.25rem)]" : ""
        }`}
        style={{ ["--panel-w" as string]: `${PANEL_W}px` }}
      >
        {claude && (
          <DockButton label={tr("Fråga Hilltop")} active={askOpen} onClick={() => setAskOpen((o) => !o)}>
            <Sparkles size={22} strokeWidth={1.8} />
          </DockButton>
        )}
        <DockButton label={notesOpen ? tr("Dölj anteckningar") : tr("Visa anteckningar")} hint="N" active={notesOpen} onClick={() => writeNotesOpen(!notesOpen)}>
          <NotebookPen size={22} strokeWidth={1.8} />
        </DockButton>
        <SearchMenu
          role={role}
          locale={locale}
          trigger={(open) => (
            <DockButton label={tr("Sök")} hint={`${mod} K`} onClick={open}>
              <Search size={22} strokeWidth={1.8} />
            </DockButton>
          )}
        />
        <TimeButton />
        <CreateMenu
          meId={meId}
          locale={locale}
          shortcut
          trigger={(open) => (
            <Tip label={tr("Skapa ärende")} hint="C">
              <button
                type="button"
                onClick={open}
                className="ml-1 inline-flex h-12 items-center gap-2 rounded-full bg-primary pl-4 pr-5 text-[15px] font-medium text-on-primary hover:bg-primary-hover"
              >
                <Plus size={20} strokeWidth={2.2} aria-hidden />
                {tr("Skapa")}
              </button>
            </Tip>
          )}
        />
      </div>
      {claude && <AskHilltopPanel open={askOpen} onClose={closeAsk} />}
    </>
  );
}

/** Etikett som visas ovanför knappen vid hovring och tangentbordsfokus, med kortkommandot. */
function Tip({ label, hint, hidden = false, children }: { label: string; hint?: string; hidden?: boolean; children: React.ReactNode }) {
  if (hidden) return <span className="relative inline-flex">{children}</span>;
  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 mb-3 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs text-surface opacity-0 transition-opacity delay-0 duration-100 group-focus-within/tip:opacity-100 group-hover/tip:opacity-100 group-hover/tip:delay-300"
      >
        {label}
        {hint && (
          <span className="flex items-center gap-0.5">
            {hint.split(" ").map((k) => (
              <kbd key={k} className="grid h-[18px] min-w-[18px] place-items-center rounded border border-surface/25 px-1 font-sans text-[11px] leading-none text-surface/80">
                {k}
              </kbd>
            ))}
          </span>
        )}
      </span>
    </span>
  );
}

function DockButton({ label, hint, active = false, onClick, children }: { label: string; hint?: string; active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tip label={label} hint={hint}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-pressed={active || undefined}
        className={`grid size-12 place-items-center rounded-full ${active ? "bg-primary-soft text-primary" : "text-ink-2 hover:bg-subtle hover:text-ink"}`}
      >
        {children}
      </button>
    </Tip>
  );
}

/* ---------- Tid: genväg till dagens tidsregistrering, eller klockan som går ---------- */

function formatElapsed(totalSeconds: number) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

const elapsedOf = (t: ActiveTimer, now: number) =>
  t.accumulated_seconds + (t.status === "running" && t.started_at ? Math.max(0, (now - new Date(t.started_at).getTime()) / 1000) : 0);

function TimeButton() {
  const tr = useT();
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [options, setOptions] = useState<QuickTimeOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const root = useRef<HTMLSpanElement>(null);

  const [askInOrder] = useState(answersInOrder);
  const loadTimers = useCallback(() => {
    const isNewer = askInOrder();
    read("getMyTimers")
      .then((list) => isNewer() && setTimers(list))
      .catch(() => {}); // utan nät står klockorna kvar som de var
  }, [askInOrder]);

  // Klockorna hämtas vid start, när fönstret får fokus eller fliken visas igen, och när något
  // i appen ändrat dem. Varje minut bara om en klocka går och fliken syns (den kan ha stoppats på en annan enhet).
  useEffect(() => {
    loadTimers();
  }, [loadTimers]);
  const running = timers.some((t) => t.status === "running");
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") loadTimers();
    };
    window.addEventListener(TIMERS_CHANGED, loadTimers);
    window.addEventListener("focus", loadTimers);
    document.addEventListener("visibilitychange", onVisible);
    const id = running
      ? setInterval(() => {
          if (document.visibilityState === "visible") loadTimers();
        }, 60_000)
      : undefined;
    return () => {
      window.removeEventListener(TIMERS_CHANGED, loadTimers);
      window.removeEventListener("focus", loadTimers);
      document.removeEventListener("visibilitychange", onVisible);
      if (id) clearInterval(id);
    };
  }, [loadTimers, running]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  // Projekt, ärenden och förslag hämtas i förväg i bakgrunden, så att panelen öppnas direkt vid klick.
  // Varje gång panelen öppnas uppdateras de tyst (nya ärenden, nytt datum efter midnatt).
  const optionsRef = useRef<QuickTimeOptions | null>(null);
  const inflight = useRef<Promise<QuickTimeOptions> | null>(null);
  const refreshOptions = useCallback(() => {
    inflight.current ??= read("getQuickTimeOptions")
      .then((o) => {
        optionsRef.current = o;
        setOptions(o);
        return o;
      })
      .finally(() => {
        inflight.current = null;
      });
    return inflight.current;
  }, []);

  useEffect(() => {
    // Lite efter start, så att sidans eget innehåll hinner först
    const id = setTimeout(() => void refreshOptions().catch(() => {}), 1500);
    return () => clearTimeout(id);
  }, [refreshOptions]);

  const openPanel = useCallback(async () => {
    setMenuOpen(false);
    if (optionsRef.current) {
      setPanelOpen(true);
      void refreshOptions().catch(() => {});
      return;
    }
    setLoading(true);
    try {
      await refreshOptions();
      setPanelOpen(true);
    } catch {
      // Utan nät: panelen öppnas inte – nästa tryck försöker igen
    } finally {
      setLoading(false);
    }
  }, [refreshOptions]);

  // T öppnar dagens tidsregistrering
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!bareKey(e, "t")) return;
      e.preventDefault();
      void openPanel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openPanel]);

  // Menyn med klockorna stängs med klick utanför eller Esc
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setMenuOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menuOpen]);

  const closePanel = useCallback(() => setPanelOpen(false), []);
  const onSaved = useCallback(() => {
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }, []);

  const main = timers.find((t) => t.status === "running") ?? timers[0];

  return (
    <span ref={root} className="relative inline-flex">
      {main ? (
        <Tip label={main.task_key ? `${main.task_key} · ${main.task_title}` : main.task_title} hidden={menuOpen}>
          <button
            type="button"
            onClick={() => {
              setMenuOpen((o) => !o);
              if (!optionsRef.current) void refreshOptions().catch(() => {});
            }}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            aria-label={tr("Klockan går: {time}", { time: formatElapsed(elapsedOf(main, now)) })}
            className={`inline-flex h-12 items-center gap-2.5 rounded-full px-4 font-mono text-[15px] font-medium tabular-nums ${
              main.status === "running" ? "bg-primary-soft text-primary hover:bg-primary-200" : "text-ink-2 hover:bg-subtle"
            }`}
          >
            {main.status === "running" ? (
              <span className="relative flex size-2.5" aria-hidden>
                <span className="absolute inset-0 animate-ping rounded-full bg-primary opacity-40" />
                <span className="relative size-2.5 rounded-full bg-primary" />
              </span>
            ) : (
              <Pause size={16} aria-hidden />
            )}
            {formatElapsed(elapsedOf(main, now))}
            {timers.length > 1 && <span className="font-sans text-xs text-muted">+{timers.length - 1}</span>}
          </button>
        </Tip>
      ) : (
        <DockButton label={tr("Registrera tid idag")} hint="T" onClick={() => void openPanel()} active={saved}>
          {loading ? <Loader2 size={22} className="animate-spin" /> : saved ? <Check size={22} strokeWidth={2.2} /> : <Clock size={22} strokeWidth={1.8} />}
        </DockButton>
      )}

      {menuOpen && (
        <div role="dialog" aria-label={tr("Klockor")} className="dialog absolute bottom-full right-0 mb-4 w-[22rem] rounded-xl border border-line bg-surface p-1.5 shadow-float">
          <ul>
            {timers.map((t) => (
              <TimerItem
                key={t.task_id}
                timer={t}
                now={now}
                subprojects={options?.projects.find((p) => p.id === t.project_id)?.subprojects ?? []}
                onNavigate={() => setMenuOpen(false)}
                onChanged={() => {
                  loadTimers();
                  notifyTimersChanged();
                }}
              />
            ))}
          </ul>
          <button
            type="button"
            onClick={() => void openPanel()}
            className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-line px-3 py-2.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
          >
            {loading ? <Loader2 size={15} className="animate-spin text-muted" /> : <Plus size={15} className="text-muted" />}
            {tr("Registrera tid idag")}
          </button>
        </div>
      )}

      {panelOpen &&
        options &&
        createPortal(
          <TimeEntryPanel
            key={options.todayISO /* fliken stod öppen över natten: börja om på rätt dag när datumet hämtats */}
            projects={options.projects}
            workTypes={options.workTypes}
            defaultWorkTypeId={options.defaultWorkTypeId}
            start={{ date: options.todayISO }}
            onClose={closePanel}
            onSaved={onSaved}
          />,
          document.body,
        )}
    </span>
  );
}

function TimerItem({
  timer,
  now,
  subprojects,
  onNavigate,
  onChanged,
}: {
  timer: ActiveTimer;
  now: number;
  subprojects: { id: string; name: string }[];
  onNavigate: () => void;
  onChanged: () => void;
}) {
  const tr = useT();
  const [busy, setBusy] = useState(false);
  const [askProject, setAskProject] = useState(false);
  const [subprojectId, setSubprojectId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { asking, confirm } = useConfirmClick();
  const isRunning = timer.status === "running";

  const run = async (action: () => Promise<{ error?: string }>) => {
    setBusy(true);
    const res = await safeAction(action());
    setBusy(false);
    if (res.error) return setError(res.error);
    setError(null);
    onChanged();
  };

  // Klar: tiden sparas – säg till appen, så att konfettin kan visas om veckans mål nås
  const stopAndLog = async (sub: string | null) => {
    const res = await safeAction(stopTaskTimer(timer.task_id, sub));
    if (!res.error) notifyTimeSaved();
    return res;
  };

  const log = () => {
    if (subprojects.length > 1 && !subprojectId) return setAskProject(true);
    void run(() => stopAndLog(subprojectId || null));
  };

  const title = (
    <>
      {timer.task_key && <span className="text-muted">{timer.task_key} </span>}
      {timer.task_title}
    </>
  );

  return (
    <li className="rounded-lg px-3 py-2.5">
      {timer.project_id ? (
        <Link href={`/kunder/${timer.project_id}?arende=${timer.task_id}`} onClick={onNavigate} className="line-clamp-2 text-sm hover:underline">
          {title}
        </Link>
      ) : (
        <span className="line-clamp-2 text-sm">{title}</span>
      )}
      <div className="mt-1 flex items-center gap-1.5">
        <span className={`flex-1 font-mono text-xl tabular-nums ${isRunning ? "text-ink" : "text-muted"}`}>{formatElapsed(elapsedOf(timer, now))}</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => (isRunning ? pauseTaskTimer(timer.task_id) : startTaskTimer(timer.task_id)))}
          aria-label={isRunning ? tr("Pausa klockan") : tr("Återuppta klockan")}
          title={isRunning ? tr("Pausa klockan") : tr("Återuppta klockan")}
          className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-subtle hover:text-ink"
        >
          {isRunning ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => confirm(timer.task_id, () => void run(() => discardTaskTimer(timer.task_id)))}
          aria-label={asking ? tr("Klicka igen för att ta bort") : tr("Ta bort klockan utan att logga tid")}
          title={tr("Ta bort klockan utan att logga tid")}
          className={`grid size-9 place-items-center rounded-full hover:bg-subtle hover:text-alert ${asking ? "bg-subtle text-alert" : "text-muted"}`}
        >
          <X size={17} />
        </button>
        <button
          type="button"
          disabled={busy || (askProject && !subprojectId)}
          onClick={log}
          title={tr("Logga tid och stoppa klockan")}
          className="ml-1 inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          <Check size={15} aria-hidden />
          {tr("Klar")}
        </button>
      </div>
      {askProject && subprojects.length > 1 && (
        <select
          autoFocus
          value={subprojectId}
          onChange={(e) => {
            // Man har redan tryckt Klar – att välja projekt sparar tiden direkt
            const id = e.target.value;
            setSubprojectId(id);
            if (id) void run(() => stopAndLog(id));
          }}
          aria-label={tr("Projekt")}
          className="mt-2 w-full appearance-none rounded-lg border border-line bg-surface py-1.5 pl-3 pr-8 text-sm outline-none focus:border-primary"
        >
          <option value="">{tr("Välj projekt…")}</option>
          {subprojects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {asking && <p role="status" className="mt-1.5 text-xs text-alert">{tr("Klicka igen för att ta bort klockan. Tiden loggas inte.")}</p>}
      {error && <p className="mt-1.5 text-xs text-alert">{error}</p>}
    </li>
  );
}
