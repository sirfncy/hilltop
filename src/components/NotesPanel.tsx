"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, Building2, Globe, Lock, Search, Trash2, X } from "lucide-react";
import { MentionText, MentionTextarea, findMentions } from "@/components/TaskBits";
import { createNote, deleteNote, loadNotesPanel, setNoteShared, updateNote, type NotesPanelData } from "@/lib/actions/notes";
import type { Note } from "@/lib/data/notes";
import { useLocale, useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";
import { dateLocale } from "@/lib/i18n";

type View = { kind: "list" } | { kind: "note"; id: string };

const titleOf = (body: string) => body.trim().split("\n")[0].slice(0, 120);
const restOf = (body: string) => body.trim().split("\n").slice(1).join(" ").trim();

const ICON_BTN = "grid size-8 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink";

/**
 * Anteckningar i en panel till höger som går att visa och dölja var du än är i appen.
 * Listan, en ny anteckning och en öppnad anteckning visas i samma panel – inga dialoger ovanpå.
 */
export function NotesPanel({
  open,
  request,
  onClose,
}: {
  open: boolean;
  /** En anteckning som ska öppnas (från sök, notis eller länk) */
  request: { id: string } | null;
  onClose: () => void;
}) {
  const tr = useT();
  const [data, setData] = useState<NotesPanelData | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>({ kind: "list" });
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Hämtas när panelen öppnas (och på nytt varje gång, så att kollegors anteckningar kommer med)
  useEffect(() => {
    if (!open) return;
    let alive = true;
    loadNotesPanel()
      .then((d) => {
        if (!alive) return;
        setData(d);
        setFailed(false);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [open]);

  // Öppna en viss anteckning så fort listan finns
  const [handled, setHandled] = useState<{ id: string } | null>(null);
  if (request && request !== handled && data) {
    setHandled(request);
    if (data.notes.some((n) => n.id === request.id)) setView({ kind: "note", id: request.id });
  }

  const setNotes = (fn: (list: Note[]) => Note[]) => setData((d) => (d ? { ...d, notes: fn(d.notes) } : d));

  const filtered = useMemo(() => {
    const list = [...(data?.notes ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const q = query.trim().toLowerCase();
    return q ? list.filter((n) => n.body.toLowerCase().includes(q) || n.project_name?.toLowerCase().includes(q)) : list;
  }, [data, query]);

  const current = view.kind === "note" ? data?.notes.find((n) => n.id === view.id) : null;

  return (
    <div className="flex h-full flex-col">
      {view.kind === "list" && (
        <>
          <header className="flex items-center gap-1 px-5 pb-3 pt-5">
            <h2 className="flex-1 font-display text-lg font-medium">{tr("Anteckningar")}</h2>
            <CloseButton onClose={onClose} />
          </header>

          <Composer
            data={data}
            draft={draft}
            setDraft={setDraft}
            focusKey={open}
            onSaved={(note) => {
              setNotes((list) => [note, ...list]);
              setDraft("");
            }}
          />

          <div className="px-5 pb-2 pt-5">
            <label className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 transition-colors focus-within:border-primary">
              <Search size={15} className="shrink-0 text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tr("Sök")}
                aria-label={tr("Sök bland anteckningar")}
                className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none focus-visible:shadow-none!"
              />
            </label>
          </div>

          <div className="flex-1 overflow-y-auto px-2 pb-4">
            {!data && !failed && <ListSkeleton />}
            {failed && !data && <p className="px-3 py-10 text-center text-sm text-muted">{tr("Anteckningarna kunde inte hämtas.")}</p>}
            {data && filtered.length === 0 && (
              <p className="px-3 py-12 text-center text-sm text-muted">{query.trim() ? tr("Inga träffar.") : tr("Inga anteckningar än")}</p>
            )}
            {data && filtered.length > 0 && (
              <ul>
                {filtered.map((n) => (
                  <li key={n.id}>
                    <NoteRow note={n} meId={data.meId} onOpen={() => setView({ kind: "note", id: n.id })} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {view.kind === "note" && current && data && (
        <NoteView
          key={current.id}
          note={current}
          data={data}
          onClose={onClose}
          onBack={() => setView({ kind: "list" })}
          onChange={(next) => setNotes((list) => list.map((n) => (n.id === next.id ? next : n)))}
          onDelete={(id) => {
            setNotes((list) => list.filter((n) => n.id !== id));
            setView({ kind: "list" });
          }}
          onError={setError}
        />
      )}

      {error && (
        <p role="alert" className="mx-5 mb-4 rounded-lg bg-epic-red-bg px-3 py-2 text-sm text-epic-red-fg">
          {error}
        </p>
      )}
    </div>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  const tr = useT();
  return (
    <button type="button" onClick={onClose} aria-label={tr("Dölj anteckningar")} title={tr("Dölj anteckningar")} className={ICON_BTN}>
      <X size={18} />
    </button>
  );
}

function NoteRow({ note, meId, onOpen }: { note: Note; meId: string; onOpen: () => void }) {
  const tz = useTimeZone();
  const locale = useLocale();
  const rest = restOf(note.body);
  return (
    <button type="button" onClick={onOpen} className="flex w-full flex-col gap-1 rounded-lg px-3 py-3 text-left hover:bg-subtle">
      <span className="truncate text-sm font-medium">{titleOf(note.body) || "…"}</span>
      {rest && <span className="line-clamp-2 text-sm text-ink-2">{rest}</span>}
      <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
        <span className="shrink-0">{formatInTz(note.created_at, tz, { day: "numeric", month: "short" }, dateLocale(locale))}</span>
        {note.project_name && (
          <span className="flex min-w-0 items-center gap-1">
            <Building2 size={11} className="shrink-0" aria-hidden />
            <span className="truncate">{note.project_name}</span>
          </span>
        )}
        <Visibility note={note} meId={meId} iconOnly />
      </span>
    </button>
  );
}

/** Lås = bara du, jordglob = delad. Andras anteckningar visar vem som skrev. */
function Visibility({ note, meId, iconOnly = false }: { note: Note; meId: string; iconOnly?: boolean }) {
  const tr = useT();
  const others = note.author_id !== meId;
  const label = others
    ? tr("Delad av {name}", { name: note.author_name ?? tr("kollega") })
    : note.shared
      ? note.project_id
        ? tr("Delad med projektet")
        : tr("Delad med alla")
      : tr("Bara du");
  const Icon = note.shared || others ? Globe : Lock;
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1" title={label}>
      <Icon size={12} aria-hidden />
      {iconOnly ? <span className="sr-only">{label}</span> : label}
    </span>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-1 px-3 py-2" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="space-y-2 py-3">
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-subtle" />
          <div className="h-3 w-full animate-pulse rounded bg-subtle" />
          <div className="h-2.5 w-1/3 animate-pulse rounded bg-subtle" />
        </div>
      ))}
    </div>
  );
}

/** Skrivfältet överst i panelen: skriv, välj kund och vem som ser den, spara. */
function Composer({
  data,
  draft,
  setDraft,
  focusKey,
  onSaved,
}: {
  data: NotesPanelData | null;
  draft: string;
  setDraft: (v: string) => void;
  /** Fältet får fokus när panelen öppnas */
  focusKey: boolean;
  onSaved: (note: Note) => void;
}) {
  const tr = useT();
  const [projectId, setProjectId] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!focusKey) return;
    // Vänta tills panelen hunnit bli synlig – dolda fält kan inte få fokus
    const id = setTimeout(() => field.current?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(id);
  }, [focusKey]);

  const save = () =>
    startTransition(async () => {
      const body = draft.trim();
      if (!body || !data) return;
      const mentions = findMentions(body, data.people);
      let id = `local-${Date.now()}`;
      if (!data.demo) {
        const res = await createNote({ body, projectId: projectId || null, shared, mentions });
        if (res.error || !res.id) return setError(res.error ?? tr("Anteckningen kunde inte sparas."));
        id = res.id;
      }
      setError(null);
      const now = new Date().toISOString();
      onSaved({
        id,
        body,
        project_id: projectId || null,
        project_name: data.projects.find((p) => p.id === projectId)?.name ?? null,
        shared,
        author_id: data.meId,
        author_name: data.meName,
        mentions,
        created_at: now,
        updated_at: now,
      });
      field.current?.focus();
    });

  return (
    <div className="px-5">
      <div className="rounded-xl border border-line-strong bg-surface transition-colors focus-within:border-primary">
        <MentionTextarea
          textareaRef={field}
          value={draft}
          onValueChange={setDraft}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              if (!pending) save();
            }
          }}
          people={data?.people ?? []}
          listBelow
          aria-label={tr("Ny anteckning")}
          placeholder={tr("Skriv en anteckning …")}
          className="block max-h-[40vh] min-h-24 w-full resize-none bg-transparent px-3.5 py-3 text-[15px] leading-relaxed outline-none! shadow-none! [field-sizing:content] placeholder:text-muted/70"
        />
        <div className="flex items-center gap-1.5 border-t border-line p-1.5">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            aria-label={tr("Kund")}
            className="h-8 min-w-0 flex-1 appearance-none truncate rounded-md bg-transparent pl-2 pr-7 text-sm text-ink-2 outline-none hover:bg-subtle focus-visible:bg-subtle"
          >
            <option value="">{tr("Ingen kund")}</option>
            {data?.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <div role="radiogroup" aria-label={tr("Vem ska se den?")} className="flex shrink-0 rounded-md bg-subtle p-0.5">
            {[
              { v: false, icon: Lock, label: tr("Bara jag") },
              { v: true, icon: Globe, label: tr("Alla") },
            ].map((o) => (
              <button
                key={String(o.v)}
                type="button"
                role="radio"
                aria-checked={shared === o.v}
                onClick={() => setShared(o.v)}
                className={`inline-flex h-7 items-center gap-1 rounded px-2 text-xs ${shared === o.v ? "bg-surface font-medium text-ink shadow-card" : "text-muted hover:text-ink"}`}
              >
                <o.icon size={12} aria-hidden />
                {o.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={save}
            disabled={!draft.trim() || !data || pending}
            title={tr("Spara") + " (⌘/Ctrl + Enter)"}
            className="h-8 shrink-0 rounded-md bg-primary px-3.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {pending ? tr("Sparar…") : tr("Spara")}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-alert">{error}</p>}
    </div>
  );
}

/** Öppnad anteckning. Din egen sparas av sig själv medan du skriver; andras kan du läsa. */
function NoteView({
  note,
  data,
  onClose,
  onBack,
  onChange,
  onDelete,
  onError,
}: {
  note: Note;
  data: NotesPanelData;
  onClose: () => void;
  onBack: () => void;
  onChange: (n: Note) => void;
  onDelete: (id: string) => void;
  onError: (msg: string | null) => void;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = useLocale();
  const mine = note.author_id === data.meId;
  const [text, setText] = useState(note.body);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  // Senast sparade version – så att varje ändring bara sparas en gång och nya @-taggar bara får en notis
  const savedRef = useRef({ body: note.body.trim(), mentions: note.mentions });
  const latest = useRef({ text, note, data, onChange, onError });
  useEffect(() => {
    latest.current = { text, note, data, onChange, onError };
  });

  // Sparar av sig själv en stund efter att du slutat skriva, och direkt när du lämnar anteckningen
  useEffect(() => {
    if (!mine) return;
    const body = text.trim();
    if (!body || body === savedRef.current.body) return;
    const id = setTimeout(() => void persist(), 800);
    return () => clearTimeout(id);
  }, [text, mine]);
  useEffect(() => () => void persist(), []);

  async function persist() {
    const { text, note, data, onChange, onError } = latest.current;
    const body = text.trim();
    if (!body || body === savedRef.current.body || note.author_id !== data.meId) return;
    const mentions = findMentions(body, data.people);
    const before = new Set(savedRef.current.mentions);
    savedRef.current = { body, mentions };
    setStatus("saving");
    if (!data.demo) {
      const res = await updateNote(note.id, body, mentions, mentions.filter((m) => !before.has(m)));
      if (res.error) {
        setStatus("idle");
        return onError(res.error);
      }
    }
    onError(null);
    onChange({ ...note, body, mentions, updated_at: new Date().toISOString() });
    setStatus("saved");
  }

  const toggleShared = () =>
    startTransition(async () => {
      if (!data.demo) {
        const res = await setNoteShared(note.id, !note.shared);
        if (res.error) return onError(res.error);
      }
      onChange({ ...note, shared: !note.shared });
    });

  const remove = () =>
    startTransition(async () => {
      if (!data.demo) {
        const res = await deleteNote(note.id);
        if (res.error) return onError(res.error);
      }
      // Inget att spara när den är borta: markera det som står i fältet som redan sparat
      savedRef.current.body = latest.current.text.trim();
      onDelete(note.id);
    });

  return (
    <>
      <header className="flex items-center gap-1 px-3 pb-1 pt-4">
        <button type="button" onClick={onBack} aria-label={tr("Tillbaka")} title={tr("Tillbaka")} className={ICON_BTN}>
          <ArrowLeft size={18} />
        </button>
        <span className="flex-1 px-1 text-xs text-muted" aria-live="polite">
          {status === "saving" ? tr("Sparar…") : status === "saved" ? tr("Sparat") : ""}
        </span>
        {mine &&
          (confirming ? (
            <span className="flex items-center gap-1.5 text-sm">
              <button type="button" onClick={remove} disabled={pending} className="rounded-md bg-alert px-2.5 py-1 text-on-alert">
                {tr("Ta bort")}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="rounded-md px-2 py-1 text-ink-2 hover:bg-subtle">
                {tr("Behåll")}
              </button>
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={toggleShared}
                disabled={pending}
                aria-label={note.shared ? tr("Gör privat") : tr("Dela med alla")}
                title={note.shared ? tr("Gör privat") : tr("Dela med alla")}
                className={ICON_BTN}
              >
                {note.shared ? <Globe size={16} /> : <Lock size={16} />}
              </button>
              <button type="button" onClick={() => setConfirming(true)} aria-label={tr("Ta bort")} title={tr("Ta bort")} className={`${ICON_BTN} hover:text-alert`}>
                <Trash2 size={16} />
              </button>
            </>
          ))}
        <CloseButton onClose={onClose} />
      </header>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pb-2 text-xs text-muted">
        <span>{formatInTz(note.created_at, tz, { day: "numeric", month: "short", year: "numeric" }, dateLocale(locale))}</span>
        {!mine && note.author_name && <span>{note.author_name}</span>}
        {note.project_name && (
          <span className="inline-flex items-center gap-1">
            <Building2 size={11} aria-hidden />
            {note.project_name}
          </span>
        )}
        <Visibility note={note} meId={data.meId} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        {mine ? (
          <MentionTextarea
            value={text}
            onValueChange={(v) => {
              setText(v);
              setStatus("idle");
            }}
            onBlur={() => void persist()}
            people={data.people}
            listBelow
            aria-label={tr("Anteckning")}
            className="block h-[calc(100dvh-12rem)] w-full resize-none bg-transparent py-2 text-[15px] leading-relaxed outline-none! shadow-none!"
          />
        ) : (
          <p className="whitespace-pre-wrap py-2 text-[15px] leading-relaxed">
            <MentionText text={note.body} people={data.people} linkTasks />
          </p>
        )}
      </div>
    </>
  );
}
