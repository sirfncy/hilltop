"use client";

import { OPEN_CREATE } from "@/lib/dockEvents";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { useRouter } from "next/navigation";
import { Plus, Sparkles, Users, X } from "lucide-react";
import { getCreateOptions } from "@/lib/actions/create";
import { addInboxTodo } from "@/lib/actions/inbox";
import { createProjectTask } from "@/lib/actions/projectExtras";
import { t, type Locale } from "@/lib/i18n";
import type { Person } from "@/lib/types";
import { parseHours } from "@/components/HoursField";

type Options = {
  projects: { id: string; name: string; code: string | null }[];
  people: Person[];
  /** Kunder: vilka personer som är med i vilket projekt (bara de kan tilldelas) */
  members?: Record<string, string[]>;
  epics: { id: string; name: string; project_id: string }[];
};

const PLACEHOLDERS = ["Vad ska göras?", "Något på gång?", "Vad har du i huvudet?", "Skriv en sak du inte vill glömma"];

const FIELD = "w-full appearance-none rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary disabled:bg-subtle disabled:text-muted";

/**
 * Plusknappen vid loggan: skapa ett ärende var du än är. Bara sammanfattningen är obligatorisk.
 * Utan projekt blir det en snabbuppgift i Mitt arbete (bara du ser den); med projekt ett ärende alla ser.
 */
export function CreateMenu({
  meId,
  locale,
  customer = false,
  defaultProjectId = "",
  trigger,
  shortcut = false,
}: {
  meId: string;
  locale: Locale;
  /** Kund: ärendet måste höra till ett av kundens projekt, ingen snabbuppgift och ingen person att välja. */
  customer?: boolean;
  /** Projektet du är i just nu (förvalt för kunder). */
  defaultProjectId?: string;
  /** Egen knapp i stället för plusset (t.ex. i verktygsraden till höger) */
  trigger?: (open: () => void) => React.ReactNode;
  /** Tangenten C öppnar dialogen (när man inte skriver i ett fält) */
  shortcut?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<Options | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [chosenProjectId, setProjectId] = useState(defaultProjectId);
  const [epicId, setEpicId] = useState("");
  const defaultAssignee = customer ? "" : meId;
  const [assigneeId, setAssigneeId] = useState(defaultAssignee);
  const [estimate, setEstimate] = useState("");
  const [another, setAnother] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [placeholder] = useState(() => PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)]);
  const input = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, undefined, "first", open);
  const router = useRouter();

  const reset = () => {
    setTitle("");
    setDescription("");
    setEpicId("");
    setEstimate("");
  };

  const close = () => {
    setOpen(false);
    reset();
    setProjectId(defaultProjectId);
    setAssigneeId(defaultAssignee);
    setError(null);
    setSaved(null);
  };

  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "c" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return; // en annan dialog eller panel är öppen
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shortcut]);

  // Tomma lägen kan be om dialogen (openCreate i lib/dockEvents)
  useEffect(() => {
    const onAsk = () => setOpen(true);
    window.addEventListener(OPEN_CREATE, onAsk);
    return () => window.removeEventListener(OPEN_CREATE, onAsk);
  }, []);

  // Projekt, personer och epics hämtas först när dialogen öppnas
  useEffect(() => {
    if (!open || options) return;
    let alive = true;
    getCreateOptions()
      .then((o) => alive && setOptions(o))
      // Utan nät: tomma listor – att spara ger då ett tydligt fel i stället för att dialogen hänger sig
      .catch(() => alive && setOptions({ projects: [], people: [], epics: [] }));
    return () => {
      alive = false;
    };
  }, [open, options]);

  // Kund: projektet väljs automatiskt – det man är i, annars det första man har tillgång till
  const customerDefault =
    customer && options ? ((options.projects.find((p) => p.id === defaultProjectId) ?? options.projects[0])?.id ?? "") : "";
  const projectId = chosenProjectId || customerDefault;

  const epics = options?.epics.filter((e) => e.project_id === projectId) ?? [];
  const isTask = projectId !== "";

  const assignable = customer ? (options?.people.filter((p) => options.members?.[projectId]?.includes(p.id)) ?? []) : (options?.people ?? []);

  function submit() {
    const clean = title.trim();
    if (!clean) return setError(t(locale, "Skriv en sammanfattning."));
    if (customer && !projectId) return setError(t(locale, "Du har inget projekt att skapa ärendet i än."));
    // Samma skrivsätt som överallt annars: 1,5 · 1:30 · 90m
    const hours = estimate.trim() === "" ? null : (parseHours(estimate) ?? NaN);
    if (hours !== null && (!Number.isFinite(hours) || hours < 0)) return setError(t(locale, "Estimatet ska vara ett antal timmar."));
    setError(null);
    startTransition(async () => {
      const res = isTask
        ? await createProjectTask(projectId, { title: clean, assignee_id: assigneeId || null, estimate_hours: hours, description, epic_id: epicId || null })
        : await addInboxTodo(clean, { description, estimate_hours: hours });
      if (res.error) return setError(res.error);
      router.refresh();
      if (another) {
        reset();
        setSaved(clean);
        input.current?.focus();
      } else close();
    });
  }

  return (
    <>
      {trigger ? (
        trigger(() => setOpen(true))
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t(locale, "Skapa")}
          title={t(locale, "Skapa")}
          className="rounded-md p-1.5 text-ink-2 hover:bg-nav-active/60 hover:text-ink"
        >
          <Plus size={20} />
        </button>
      )}

      {open &&
        createPortal(
        <>
          <div className="fade-in fixed inset-0 z-[60] scrim-dim" onClick={close} aria-hidden />
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={t(locale, "Skapa")} className="dialog fixed left-1/2 top-1/2 z-[70] max-h-[calc(100dvh-4rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-line bg-surface shadow-2xl">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <div className="flex items-start justify-between gap-4 px-8 pt-7">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${isTask ? "bg-primary-soft text-primary" : "bg-leaf-100 text-leaf-900"}`}>
                  {isTask ? <Users size={13} /> : <Sparkles size={13} />}
                  {t(locale, isTask ? "Nytt ärende" : "Ny snabbuppgift")}
                </span>
                <button type="button" onClick={close} aria-label={t(locale, "Stäng")} className="-mr-2 -mt-1 rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink">
                  <X size={18} />
                </button>
              </div>

              <div className="px-8 pb-2 pt-4">
                <input
                  ref={input}
                  autoFocus
                  aria-label={t(locale, "Sammanfattning")}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={300}
                  placeholder={t(locale, placeholder)}
                  className="w-full bg-transparent font-display text-2xl font-medium outline-none! shadow-none! placeholder:text-muted/60"
                />
                <textarea
                  aria-label={t(locale, "Beskrivning")}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  placeholder={t(locale, "Lägg till en beskrivning …")}
                  className="mt-3 w-full resize-none bg-transparent text-sm leading-relaxed outline-none! shadow-none! placeholder:text-muted/70"
                />
              </div>

              <div className="mx-8 grid gap-3 border-t border-line py-5 sm:grid-cols-2">
                {!customer && <label className="block">
                  <span className="mb-1 block text-xs text-ink-2">{t(locale, "Kund")}</span>
                  <select
                    value={projectId}
                    onChange={(e) => {
                      setProjectId(e.target.value);
                      setEpicId("");
                    }}
                    className={FIELD}
                  >
                    <option value="">{t(locale, "Ingen kund")}</option>
                    {options?.projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>}
                <label className="block">
                  <span className="mb-1 block text-xs text-ink-2">{t(locale, "Epic")}</span>
                  <select value={epicId} onChange={(e) => setEpicId(e.target.value)} disabled={!isTask || epics.length === 0} className={FIELD}>
                    <option value="">{t(locale, !isTask ? "Välj projekt först" : epics.length === 0 ? "Projektet har inga epics" : "Ingen epic")}</option>
                    {epics.map((e) => (
                      <option key={e.id} value={e.id}>{e.name}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-ink-2">{t(locale, "Tilldelad")}</span>
                  <select value={isTask ? assigneeId : meId} onChange={(e) => setAssigneeId(e.target.value)} disabled={!isTask} className={FIELD}>
                    <option value="">{t(locale, "Ingen")}</option>
                    {assignable.map((p) => (
                      <option key={p.id} value={p.id}>{p.full_name ?? p.email}{p.id === meId ? ` (${t(locale, "du")})` : ""}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-ink-2">{t(locale, "Estimat (timmar)")}</span>
                  <input inputMode="decimal" value={estimate} onChange={(e) => setEstimate(e.target.value)} placeholder="0" className={FIELD} />
                </label>
              </div>


              {error && <p role="alert" className="mx-8 mt-3 text-xs text-alert">{error}</p>}
              {saved && !error && <p role="status" className="mx-8 mt-3 text-xs text-muted">{t(locale, "Sparat")}: {saved}</p>}

              <div className="flex items-center justify-between gap-3 px-8 pb-7 pt-5">
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-sm text-ink-2">
                    <input type="checkbox" checked={another} onChange={(e) => setAnother(e.target.checked)} className="accent-primary" />
                    {t(locale, "Skapa en annan")}
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={close} className="rounded-md px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
                    {t(locale, "Avbryt")}
                  </button>
                  <button type="submit" disabled={pending} className="rounded-lg bg-primary px-5 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60">
                    {t(locale, isTask ? "Skapa ärende" : "Spara")}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
