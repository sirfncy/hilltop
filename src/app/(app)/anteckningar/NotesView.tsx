"use client";

import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { useEffect, useMemo, useState, useTransition } from "react";
import { FolderOpen, Globe, Lock, Plus, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Notice } from "@/components/Notice";
import { MentionText, MentionTextarea, findMentions } from "@/components/TaskBits";
import { createNote, deleteNote, setNoteShared, updateNote } from "@/lib/actions/notes";
import type { Note } from "@/lib/data/notes";
import type { Person } from "@/lib/types";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";

type Project = { id: string; name: string };

const dateLabel = (iso: string, tz: string, locale: string) => formatInTz(iso, tz, { day: "numeric", month: "short", year: "numeric" }, locale);
const titleOf = (body: string) => body.trim().split("\n")[0].slice(0, 120);

export function NotesView({
  initial,
  people,
  projects,
  meId,
  meName,
  demo,
  openId,
}: {
  initial: Note[];
  people: Person[];
  projects: Project[];
  meId: string;
  meName: string | null;
  demo: boolean;
  openId: string | null;
}) {
  const tz = useTimeZone();
  const tr = useT();
  const locale = useLocale();
  const [notes, setNotes] = useState(initial);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState(false);
  const [openNote, setOpenNote] = useState<string | null>(openId && initial.some((n) => n.id === openId) ? openId : null);
  const [error, setError] = useState<string | null>(null);

  // Ny serverdata (t.ex. efter att man klickat på en notis) ersätter listan
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setNotes(initial);
  }
  // Ny anteckning i adressen (t.ex. vald i sökningen medan du redan är här) öppnas
  const [seenOpenId, setSeenOpenId] = useState(openId);
  if (seenOpenId !== openId) {
    setSeenOpenId(openId);
    if (openId && initial.some((n) => n.id === openId)) setOpenNote(openId);
  }

  const sorted = useMemo(() => [...notes].sort((a, b) => b.created_at.localeCompare(a.created_at)), [notes]);
  const current = notes.find((n) => n.id === openNote) ?? null;

  async function save(projectId: string | null, shared: boolean): Promise<string | null> {
    const body = draft.trim();
    const mentions = findMentions(body, people);
    let id = `local-${Date.now()}`;
    if (!demo) {
      const res = await createNote({ body, projectId, shared, mentions });
      if (res.error || !res.id) return res.error ?? tr("Anteckningen kunde inte sparas.");
      id = res.id;
    }
    const now = new Date().toISOString();
    setNotes((list) => [
      { id, body, project_id: projectId, project_name: projects.find((p) => p.id === projectId)?.name ?? null, shared, author_id: meId, author_name: meName, mentions, created_at: now, updated_at: now },
      ...list,
    ]);
    setDraft("");
    setComposing(false);
    setAsking(false);
    return null;
  }

  return (
    <>
      <PageHeader
        title={tr("Anteckningar")}
        actions={
          !composing && (
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover"
            >
              <Plus size={16} />
              {tr("Ny anteckning")}
            </button>
          )
        }
      />

      {error && <Notice tone="error" className="mb-4">{error}</Notice>}

      {composing && (
        <section className="mb-8 rounded-xl border border-line bg-surface p-4">
          <MentionTextarea
            autoFocus
            value={draft}
            onValueChange={setDraft}
            people={people}
            listBelow
            aria-label={tr("Anteckning")}
            placeholder={tr("Skriv din anteckning här. Med @ taggar du någon som då får en notis.")}
            className="block min-h-64 w-full resize-y rounded-lg bg-transparent p-2 text-[15px] leading-relaxed outline-none placeholder:text-muted"
          />
          <div className="mt-3 flex items-center justify-end gap-2 border-t border-line pt-3">
            <button
              type="button"
              onClick={() => {
                setComposing(false);
                setDraft("");
              }}
              className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle"
            >
              {tr("Avbryt")}
            </button>
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => setAsking(true)}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {tr("Spara")}
            </button>
          </div>
        </section>
      )}

      <ul className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <li>
          <button
            type="button"
            onClick={() => setComposing(true)}
            className="flex h-full min-h-36 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted transition-colors hover:border-primary hover:bg-subtle hover:text-ink"
          >
            <Plus size={20} aria-hidden />
            {tr("Ny anteckning")}
          </button>
        </li>
          {sorted.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => setOpenNote(n.id)}
                className="flex h-full w-full flex-col rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:border-line-strong hover:bg-subtle"
              >
                <span className="line-clamp-1 text-sm font-medium">{titleOf(n.body)}</span>
                <span className="mt-1.5 line-clamp-4 whitespace-pre-line text-sm text-ink-2">{n.body.split("\n").slice(1).join("\n").trim() || " "}</span>
                <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-4 text-xs text-muted">
                  <span>{dateLabel(n.created_at, tz, dateLocale(locale))}</span>
                  <Badge note={n} meId={meId} />
                  {n.project_name ? (
                    <span className="inline-flex items-center gap-1">
                      <FolderOpen size={12} />
                      {n.project_name}
                    </span>
                  ) : (
                    <span>{tr("Fristående")}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
      </ul>

      {asking && <SaveDialog projects={projects} onCancel={() => setAsking(false)} onSave={save} />}

      {current && (
        <NoteDialog
          key={current.id}
          note={current}
          mine={current.author_id === meId}
          people={people}
          demo={demo}
          onClose={() => setOpenNote(null)}
          onChange={(next) => setNotes((list) => list.map((n) => (n.id === next.id ? next : n)))}
          onDelete={(id) => {
            setNotes((list) => list.filter((n) => n.id !== id));
            setOpenNote(null);
          }}
          onError={setError}
        />
      )}
    </>
  );
}

/** Visar om anteckningen är privat eller delas med andra. */
function Badge({ note, meId }: { note: Note; meId: string }) {
  const tr = useT();
  const others = note.author_id !== meId;
  const label = others ? tr("Delad av {name}", { name: note.author_name ?? tr("kollega") }) : note.shared ? (note.project_id ? tr("Delad med projektet") : tr("Delad med alla")) : tr("Bara du");
  const Icon = note.shared || others ? Globe : Lock;
  return (
    <span className="inline-flex items-center gap-1">
      <Icon size={12} />
      {label}
    </span>
  );
}

function Modal({ label, onClose, children, size = "max-w-2xl" }: { label: string; onClose: () => void; children: React.ReactNode; size?: string }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fade-in fixed inset-0 z-50 grid place-items-center bg-scrim/10 p-4" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={label} onMouseDown={(e) => e.stopPropagation()} className={`dialog max-h-[90vh] w-full ${size} overflow-y-auto rounded-xl border border-line bg-surface shadow-2xl`}>
        {children}
      </div>
    </div>
  );
}

/** Frågan som kommer när man sparar: hör anteckningen till ett projekt, och är den för dig eller för alla? */
function SaveDialog({ projects, onCancel, onSave }: { projects: Project[]; onCancel: () => void; onSave: (projectId: string | null, shared: boolean) => Promise<string | null> }) {
  const tr = useT();
  const [projectId, setProjectId] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <Modal label={tr("Spara anteckning")} onClose={onCancel} size="max-w-md">
      <div className="p-6">
        <h2 className="font-display text-lg font-medium">{tr("Spara anteckningen")}</h2>

        <label className="mt-5 block text-sm font-medium" htmlFor="note-project">{tr("Hör den till ett projekt?")}</label>
        <select
          id="note-project"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-sm outline-none focus:border-primary"
        >
          <option value="">{tr("Nej, ingen koppling")}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>

        <fieldset className="mt-5">
          <legend className="text-sm font-medium">{tr("Vem ska se den?")}</legend>
          <div className="mt-2 grid gap-2">
            {[
              { v: false, icon: Lock, t: tr("Bara jag") },
              { v: true, icon: Globe, t: tr("Alla") },
            ].map((o) => (
              <label key={String(o.v)} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 ${shared === o.v ? "border-primary bg-primary-soft" : "border-line hover:bg-subtle"}`}>
                <input type="radio" name="note-who" checked={shared === o.v} onChange={() => setShared(o.v)} className="accent-primary" />
                <o.icon size={16} className="shrink-0 text-muted" />
                <span className="text-sm font-medium">{o.t}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {error && <Notice tone="error" className="mt-4">{error}</Notice>}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">{tr("Tillbaka")}</button>
          <button
            type="button"
            disabled={pending}
            onClick={() => startTransition(async () => setError(await onSave(projectId || null, shared)))}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:bg-disabled disabled:text-disabled-ink"
          >
            {tr("Spara anteckning")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Öppnad anteckning. Skribenten redigerar direkt i rutan; andra kan bara läsa. */
function NoteDialog({
  note,
  mine,
  people,
  demo,
  onClose,
  onChange,
  onDelete,
  onError,
}: {
  note: Note;
  mine: boolean;
  people: Person[];
  demo: boolean;
  onClose: () => void;
  onChange: (n: Note) => void;
  onDelete: (id: string) => void;
  onError: (msg: string | null) => void;
}) {
  const tz = useTimeZone();
  const tr = useT();
  const locale = useLocale();
  const [text, setText] = useState(note.body);
  const [saved, setSaved] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const dirty = text.trim() !== note.body.trim();

  function save() {
    startTransition(async () => {
      const mentions = findMentions(text, people);
      const before = new Set(note.mentions);
      if (!demo) {
        const res = await updateNote(note.id, text, mentions, mentions.filter((m) => !before.has(m)));
        if (res.error) return onError(res.error);
      }
      onError(null);
      onChange({ ...note, body: text.trim(), mentions, updated_at: new Date().toISOString() });
      setSaved(true);
    });
  }

  return (
    <Modal label={tr("Anteckning")} onClose={onClose}>
      <div className="flex items-start justify-between gap-4 px-6 pt-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>{tr("Skapad {date}", { date: dateLabel(note.created_at, tz, dateLocale(locale)) })}</span>
          {note.author_name && !mine && <span>{tr("av {name}", { name: note.author_name })}</span>}
          {note.project_name ? (
            <span className="inline-flex items-center gap-1"><FolderOpen size={12} />{note.project_name}</span>
          ) : (
            <span>{tr("Fristående")}</span>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="-mr-2 -mt-1 rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </div>

      <div className="px-6 py-4">
        {mine ? (
          <MentionTextarea
            value={text}
            onValueChange={(v) => {
              setText(v);
              setSaved(false);
            }}
            people={people}
            listBelow
            aria-label={tr("Anteckning")}
            className="block min-h-72 w-full resize-y rounded-lg border border-transparent bg-transparent p-2 text-[15px] leading-relaxed outline-none hover:border-line focus:border-primary"
          />
        ) : (
          <p className="whitespace-pre-wrap p-2 text-[15px] leading-relaxed">
            <MentionText text={note.body} people={people} linkTasks />
          </p>
        )}
      </div>

      {mine && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-6 py-3">
          <button
            type="button"
            onClick={() =>
              startTransition(async () => {
                if (!demo) {
                  const res = await setNoteShared(note.id, !note.shared);
                  if (res.error) return onError(res.error);
                }
                onChange({ ...note, shared: !note.shared });
              })
            }
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-ink-2 hover:bg-subtle"
            title={tr("Byt vem som ser anteckningen")}
          >
            {note.shared ? <Globe size={14} /> : <Lock size={14} />}
            {note.shared ? (note.project_id ? tr("Delad med projektet") : tr("Delad med alla")) : tr("Bara du")}
          </button>

          {confirming ? (
            <span className="inline-flex items-center gap-2 text-sm">
              {tr("Ta bort för alltid?")}
              <button
                type="button"
                onClick={() =>
                  startTransition(async () => {
                    if (!demo) {
                      const res = await deleteNote(note.id);
                      if (res.error) return onError(res.error);
                    }
                    onDelete(note.id);
                  })
                }
                className="rounded-md bg-alert px-2.5 py-1 text-on-alert"
              >
                {tr("Ta bort")}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="rounded-md px-2 py-1 text-ink-2 hover:bg-subtle">{tr("Behåll")}</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-subtle hover:text-alert">
              <Trash2 size={14} />
              {tr("Ta bort")}
            </button>
          )}

          <span className="ml-auto flex items-center gap-3">
            {saved && !dirty && <span className="text-xs text-muted">{tr("Sparat")}</span>}
            <button
              type="button"
              disabled={!dirty || !text.trim() || pending}
              onClick={save}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {tr("Spara")}
            </button>
          </span>
        </div>
      )}
    </Modal>
  );
}
