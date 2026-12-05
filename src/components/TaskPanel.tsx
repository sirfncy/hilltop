"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowDownUp, Check, ChevronDown, CornerLeftUp, FileText, KanbanSquare, Paperclip, Pencil, SmilePlus, X } from "lucide-react";
import { addComment, getTaskDetail, notifyMentions, toggleReaction, type TaskPatch, type UploadedFile } from "@/lib/actions/tasks";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { EpicColor } from "@/lib/epicColors";
import { REACTION_EMOJIS, type BoardCard, type Comment, type Epic, type Person, type StatusColumn, type TaskDetail, type TaskRef } from "@/lib/types";
import { AssigneeMenu, Avatar, AvatarStack } from "./AssigneeMenu";
import { HoursField } from "./HoursField";
import { formatHours } from "@/lib/format";
import { EpicMenu } from "./EpicMenu";
import { SeenIcon, formatSeen } from "./Seen";
import { AiBadge, Lightbox, MentionText, MentionTextarea, PriorityMenu, findMentions, useClickOutside } from "./TaskBits";
import { Checklist, DeadlineInput, LinkedTasks, Subtasks } from "./TaskSections";
import { PanelSkeleton } from "./Skeletons";
import { AddMenu, TaskLinks, type AddKind } from "./TaskLinks";
import { useTimeZone } from "./TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";

const STATUS_LABEL: Record<BoardCard["status"], string> = {
  inbox: "Inkorg",
  todo: "Att göra",
  in_progress: "Pågår",
  done: "Klart",
};
const MAX_FILE_MB = 25;

/**
 * Sidopanel för en task: titel, person, epic, estimat, beskrivning och kommentarer med bilagor.
 * `onPatch` uppdaterar kortet på brädet direkt; panelen sparar sedan i databasen.
 */
export function TaskPanel({
  card,
  people,
  epics,
  onCreateEpic,
  onPatch,
  onMove,
  onClose,
  onOpenTask,
  onSetSprint,
  meId = null,
}: {
  card: BoardCard;
  people: Person[];
  epics: Epic[];
  onCreateEpic: (name: string, color: EpicColor) => Promise<Epic | null>;
  onPatch: (patch: TaskPatch) => Promise<void>;
  /** Byter status (= kolumn på brädet) */
  onMove: (column: StatusColumn) => Promise<void>;
  onClose: () => void;
  /** Öppna ett annat ärende i panelen (deluppgift, länkat ärende, huvudärende) */
  onOpenTask?: (ref: TaskRef) => void;
  /** Flytta ärendet till en sprint (aktiv sprint = brädet) */
  onSetSprint?: (sprintId: string | null) => Promise<void>;
  /** Den inloggades id – förvald person på nya deluppgifter */
  meId?: string | null;
}) {
  const tz = useTimeZone();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [image, setImage] = useState<{ src: string; name: string } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Vad plus-menyn håller på att lägga till (deluppgift, checklista, länk …)
  const [adding, setAdding] = useState<AddKind | null>(null);
  const [newestFirst, setNewestFirst] = useState(false);
  const scrollToNew = useRef(false);

  const reload = async () => setDetail(await getTaskDetail(card.id));

  useEffect(() => {
    let alive = true;
    // Ett anrop: hämtar ärendet och markerar det som sett
    getTaskDetail(card.id, { markSeen: true }).then((d) => {
      if (!alive) return;
      setDetail(d);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [card.id]);

  // Efter en ny kommentar: scrolla ner (eller upp) till den
  useEffect(() => {
    if (!scrollToNew.current || !detail) return;
    scrollToNew.current = false;
    requestAnimationFrame(() => {
      const list = scroller.current?.querySelectorAll("[data-comment]");
      const target = newestFirst ? list?.[0] : list?.[list.length - 1];
      target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }, [detail, newestFirst]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    panel.current?.focus();
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <>
      <div className="fade-in fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={card.title}
        className="slideover fixed inset-y-0 right-0 z-50 flex w-full max-w-[460px] flex-col border-l border-line bg-surface shadow-2xl outline-none"
      >
        <header className="flex items-center gap-2 border-b border-line px-6 py-3">
          {card.key && <span className="rounded bg-leaf-100 px-1.5 py-0.5 text-[11px] font-medium text-leaf-900">{card.key}</span>}
          <span className="truncate text-xs text-muted">{detail?.project_name}</span>
          {(detail?.ai_generated ?? card.ai_generated) && <AiBadge withLabel />}
          <button
            type="button"
            onClick={onClose}
            aria-label="Stäng"
            className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
          >
            <X size={18} />
          </button>
        </header>

        <div ref={scroller} className="flex-1 overflow-y-auto px-6 py-5">
          {detail?.parent && (
            <button
              type="button"
              onClick={() => onOpenTask?.(detail.parent!)}
              className="mb-1 inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 text-xs text-muted hover:bg-subtle hover:text-ink"
            >
              <CornerLeftUp size={12} className="shrink-0" />
              <span className="truncate">Deluppgift till {detail.parent.key ? `${detail.parent.key} ` : ""}{detail.parent.title}</span>
            </button>
          )}
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <EditableTitle key={card.id} value={card.title} onSave={(title) => onPatch({ title })} />
            </div>
            <div className="mt-0.5">
              <AddMenu figmaUrl={detail?.figma_url ?? null} canSubtask={!detail?.parent} onPick={setAdding} />
            </div>
          </div>
          {detail && (
            <TaskLinks
              key={card.id}
              taskId={card.id}
              figmaUrl={detail.figma_url}
              documents={detail.documents}
              adding={adding === "figma" || adding === "doc" ? adding : null}
              onAddingChange={() => setAdding(null)}
              onFigmaChange={async (figma_url) => {
                setDetail((d) => (d ? { ...d, figma_url } : d));
                await onPatch({ figma_url });
              }}
              onDocumentsChange={(documents) => setDetail((d) => (d ? { ...d, documents } : d))}
            />
          )}
          {detail && onSetSprint && !detail.parent && card.status !== "done" && detail.active_sprint_id && detail.sprint_id !== detail.active_sprint_id && (
            <button
              type="button"
              onClick={async () => {
                const sprint = detail.active_sprint_id;
                setDetail((d) => (d ? { ...d, sprint_id: sprint } : d));
                await onSetSprint(sprint);
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle hover:text-ink"
            >
              <KanbanSquare size={13} />
              Skicka till aktivt bräde
            </button>
          )}

          <dl className="mt-5 grid grid-cols-[110px_1fr] items-center gap-y-2 text-sm">
            <dt className="text-muted">Status</dt>
            <dd>
              <StatusMenu
                columns={detail?.columns ?? []}
                columnId={card.board_column_id}
                status={card.status}
                onChange={onMove}
              />
            </dd>

            <dt className="text-muted">Tilldelad</dt>
            <dd>
              <AssigneeMenu
                people={people}
                value={card.assignee_id}
                onChange={async (assignee_id) => {
                  await onPatch({ assignee_id });
                  await reload();
                }}
                showName
              />
            </dd>

            {detail && (
              <>
                <dt className="text-muted">Sedd av</dt>
                <dd className="px-1.5 py-1">
                  {detail.reads.length === 0 ? (
                    <span className="text-muted">Ingen annan ännu</span>
                  ) : (
                    <span title={detail.reads.map((r) => `${r.name ?? "Okänd"} · ${formatSeen(r.seen_at, tz)}`).join("\n")}>
                      <AvatarStack people={detail.reads.map((r) => ({ name: r.name }))} />
                      <span className="sr-only">{detail.reads.map((r) => `${r.name} ${formatSeen(r.seen_at, tz)}`).join(", ")}</span>
                    </span>
                  )}
                </dd>
              </>
            )}

            <dt className="text-muted">Prioritet</dt>
            <dd>
              <PriorityMenu value={card.priority} onChange={(priority) => onPatch({ priority })} />
            </dd>

            <dt className="text-muted">Deadline</dt>
            <dd>
              <DeadlineInput value={card.due_date} onSave={(due_date) => onPatch({ due_date })} />
            </dd>

            <dt className="text-muted">Epic</dt>
            <dd>
              <EpicMenu
                epics={epics.filter((e) => e.project_id === card.project_id)}
                value={card.epic_id}
                onChange={(epic_id) => onPatch({ epic_id })}
                onCreate={onCreateEpic}
              />
            </dd>

            <dt className="text-muted">
              <label htmlFor="estimate">Estimat</label>
            </dt>
            <dd>
              <HoursField
                id="estimate"
                key={`${card.id}-${card.estimate_hours}`}
                initial={card.estimate_hours}
                onCommit={(estimate_hours) => onPatch({ estimate_hours })}
                placeholder="t.ex. 1,5 eller 1:15"
                className="w-36"
              />
            </dd>

            <dt className="text-muted">Tid registrerad</dt>
            <dd className="px-1.5 py-1">
              <span className={card.estimate_hours != null && card.time_spent > card.estimate_hours ? "font-medium text-alert" : ""}>
                {formatHours(card.time_spent)}
              </span>
              {card.estimate_hours != null && card.estimate_hours > 0 && (
                <span className="text-muted"> av {formatHours(card.estimate_hours)}</span>
              )}
              {card.estimate_hours != null && card.estimate_hours > 0 && (
                <span className="mt-1.5 block h-1 w-40 overflow-hidden rounded-full bg-subtle" aria-hidden>
                  <span
                    className={`block h-full rounded-full ${card.time_spent > card.estimate_hours ? "bg-alert" : "bg-leaf-700"}`}
                    style={{ width: `${Math.min(100, (card.time_spent / card.estimate_hours) * 100)}%` }}
                  />
                </span>
              )}
            </dd>

          </dl>

          <section className="mt-6">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted">Beskrivning</h3>
            {loading ? (
              <div className="mt-2 h-16 animate-pulse rounded-lg bg-subtle" />
            ) : (
              <Description
                key={detail?.id ?? "none"}
                value={detail?.description ?? ""}
                disabled={!detail}
                people={people}
                onSave={async (description) => {
                  const before = new Set(findMentions(detail?.description ?? "", people));
                  await onPatch({ description: description || null });
                  setDetail((d) => (d ? { ...d, description } : d));
                  const added = findMentions(description, people).filter((id) => !before.has(id));
                  if (added.length) await notifyMentions(card.id, added, "en beskrivning");
                }}
              />
            )}
          </section>

          {detail && (
            <>
              {!detail.parent && (
                <Subtasks
                  key={`sub-${detail.id}`}
                  taskId={detail.id}
                  items={detail.subtasks}
                  people={people}
                  meId={meId}
                  adding={adding === "subtask"}
                  onAddingChange={(v) => setAdding(v ? "subtask" : null)}
                  onChange={(subtasks) => setDetail((d) => (d ? { ...d, subtasks } : d))}
                  onOpen={(id) => {
                    const ref = detail.subtasks.find((s) => s.id === id);
                    if (ref) onOpenTask?.(ref);
                  }}
                />
              )}
              <Checklist
                key={`check-${detail.id}`}
                taskId={detail.id}
                items={detail.checklist}
                adding={adding === "checklist"}
                onAddingChange={(v) => setAdding(v ? "checklist" : null)}
                onChange={(checklist) => setDetail((d) => (d ? { ...d, checklist } : d))}
              />
              <LinkedTasks
                key={`links-${detail.id}`}
                taskId={detail.id}
                projectId={detail.project_id}
                items={detail.links}
                picking={adding === "link"}
                onPickingChange={(v) => setAdding(v ? "link" : null)}
                onChange={(links) => setDetail((d) => (d ? { ...d, links } : d))}
                onOpen={(id) => {
                  const ref = detail.links.find((l) => l.id === id);
                  if (ref) onOpenTask?.(ref);
                }}
              />
            </>
          )}

          <section className="mt-8">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted">
                Kommentarer {detail && detail.comments.length > 0 && <span>· {detail.comments.length}</span>}
              </h3>
              {detail && detail.comments.length > 1 && (
                <button
                  type="button"
                  onClick={() => setNewestFirst((v) => !v)}
                  className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
                >
                  <ArrowDownUp size={12} aria-hidden />
                  {newestFirst ? "Senaste först" : "Senaste sist"}
                </button>
              )}
            </div>
            {loading ? (
              <div className="mt-4"><PanelSkeleton /></div>
            ) : !detail ? (
              <p className="mt-3 text-sm text-muted">Kommentarer finns när Supabase är kopplat.</p>
            ) : detail.comments.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Inga kommentarer än.</p>
            ) : (
              <ol className="mt-3 space-y-3">
                {(newestFirst ? [...detail.comments].reverse() : detail.comments).map((c) => (
                  <li key={c.id} data-comment className="flex gap-3 rounded-xl border border-line p-3.5">
                    <Avatar name={c.author_name} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="text-sm font-medium">{c.author_name ?? "Okänd"}</span>
                        <time className="text-xs text-muted" dateTime={c.created_at}>
                          {formatTime(c.created_at, tz)}
                        </time>
                        <CommentSeen comment={c} detail={detail} />
                      </div>
                      {c.body && (
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">
                          <MentionText text={c.body} people={people} />
                        </p>
                      )}
                      {c.attachments.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-2">
                          {c.attachments.map((a) => (
                            <li key={a.id}>
                              <a
                                href={a.url ?? undefined}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => {
                                  // Bilder öppnas stort här i stället för i en ny flik
                                  if (!a.url || !a.mime_type?.startsWith("image/")) return;
                                  e.preventDefault();
                                  setImage({ src: a.url, name: a.name });
                                }}
                                className="group flex max-w-56 items-center gap-2 rounded-lg border border-line px-2 py-1.5 text-xs hover:border-line-strong"
                              >
                                {a.mime_type?.startsWith("image/") && a.url ? (
                                  // eslint-disable-next-line @next/next/no-img-element -- tillfällig länk från Supabase
                                  <img src={a.url} alt="" className="size-8 rounded object-cover" />
                                ) : (
                                  <FileText size={16} className="shrink-0 text-muted" />
                                )}
                                <span className="min-w-0">
                                  <span className="block truncate group-hover:underline">{a.name}</span>
                                  {a.size != null && <span className="text-muted">{formatSize(a.size)}</span>}
                                </span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                      <Reactions
                        comment={c}
                        onChange={(reactions) =>
                          setDetail((d) => (d ? { ...d, comments: d.comments.map((x) => (x.id === c.id ? { ...x, reactions } : x)) } : d))
                        }
                      />
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        {detail && (
          <CommentForm
            taskId={card.id}
            people={people}
            onSaved={async () => {
              scrollToNew.current = true;
              await reload();
            }}
          />
        )}
      </aside>
      {image && <Lightbox src={image.src} name={image.name} onClose={() => setImage(null)} />}
    </>
  );
}

function EditableTitle({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> }) {
  const [text, setText] = useState(value);
  return (
    <textarea
      value={text}
      rows={1}
      aria-label="Titel"
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const t = text.trim();
        if (!t) return setText(value);
        if (t !== value) onSave(t);
      }}
      className="field-sizing-content w-full resize-none rounded-md font-display text-xl font-medium leading-snug outline-none hover:bg-subtle focus:bg-subtle"
    />
  );
}

const TONE: Record<BoardCard["status"], { tag: string; dot: string }> = {
  inbox: { tag: "border-line bg-subtle text-ink-2", dot: "border border-line-strong bg-surface" },
  todo: { tag: "border-line bg-subtle text-ink-2", dot: "border border-line-strong bg-surface" },
  in_progress: { tag: "border-sun-700/30 bg-sun-100 text-sun-900", dot: "bg-sun-700" },
  done: { tag: "border-leaf-300 bg-leaf-100 text-leaf-900", dot: "bg-leaf-700" },
};

/** Status som tagg. Klick öppnar projektets kolumner; ett val flyttar ärendet dit. */
function StatusMenu({
  columns,
  columnId,
  status,
  onChange,
}: {
  columns: StatusColumn[];
  columnId: string | null;
  status: BoardCard["status"];
  onChange: (column: StatusColumn) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = columns.find((c) => c.id === columnId);
  const tone = TONE[current?.task_status ?? status];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Status: ${current?.name ?? STATUS_LABEL[status]}. Byt status`}
        disabled={columns.length === 0}
        onClick={() => setOpen((o) => !o)}
        className={`ml-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-shadow enabled:hover:shadow-sm ${tone.tag}`}
      >
        <span className={`size-2 rounded-full ${tone.dot}`} aria-hidden />
        {current?.name ?? STATUS_LABEL[status]}
        {columns.length > 0 && <ChevronDown size={12} className="opacity-60" aria-hidden />}
      </button>

      {open && (
        <ul role="listbox" aria-label="Välj status" className="absolute left-0 z-30 mt-1 w-52 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {columns.map((c) => {
            const t = TONE[c.task_status ?? "todo"];
            return (
              <li key={c.id} role="option" aria-selected={c.id === columnId}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (c.id !== columnId) onChange(c);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
                >
                  <span className={`size-2 shrink-0 rounded-full ${t.dot}`} aria-hidden />
                  <span className="flex-1 truncate">{c.name}</span>
                  {c.id === columnId && <Check size={14} className="text-primary" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Beskrivningen i en egen ruta. Visas som text (med @-taggar i blått);
 * klick på rutan gör den redigerbar.
 */
function Description({
  value,
  disabled,
  people,
  onSave,
}: {
  value: string;
  disabled: boolean;
  people: Person[];
  onSave: (v: string) => Promise<void>;
}) {
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  const box = "mt-2 w-full rounded-lg border border-line bg-subtle/50 px-3 py-2.5 text-sm leading-relaxed";

  if (!editing) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setEditing(true)}
        aria-label="Redigera beskrivning"
        className={`group relative flex min-h-20 items-start text-left transition-colors enabled:hover:border-line-strong ${box}`}
      >
        {text.trim() ? (
          <span className="block whitespace-pre-wrap text-ink-2">
            <MentionText text={text} people={people} />
          </span>
        ) : (
          <span className="block text-muted">Lägg till en beskrivning… Skriv @ för att nämna någon</span>
        )}
        {!disabled && <Pencil size={13} className="absolute right-2.5 top-2.5 text-muted opacity-0 group-hover:opacity-100" aria-hidden />}
      </button>
    );
  }

  return (
    <MentionTextarea
      value={text}
      people={people}
      listBelow
      autoFocus
      aria-label="Beskrivning"
      placeholder="Lägg till en beskrivning… Skriv @ för att nämna någon"
      onValueChange={setText}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setEditing(false);
        if (text.trim() !== value.trim()) onSave(text.trim());
      }}
      className={`field-sizing-content min-h-20 resize-none bg-surface outline-none placeholder:text-muted focus:border-primary ${box}`}
    />
  );
}

function CommentForm({ taskId, people, onSaved }: { taskId: string; people: Person[]; onSaved: () => Promise<void> }) {
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const picker = useRef<HTMLInputElement>(null);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = [...list];
    const tooBig = picked.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (tooBig) setError(`${tooBig.name} är större än ${MAX_FILE_MB} MB.`);
    setFiles((prev) => [...prev, ...picked.filter((f) => f.size <= MAX_FILE_MB * 1024 * 1024)]);
  };

  const submit = () =>
    startTransition(async () => {
      setError(null);
      // 1. Ladda upp filerna direkt till Supabase Storage
      const supabase = createClient();
      const uploaded: UploadedFile[] = [];
      for (const file of files) {
        const safe = file.name.normalize("NFD").replace(/[^\w.\-]+/g, "_");
        const path = `${taskId}/${crypto.randomUUID()}/${safe}`;
        const { error: upErr } = await supabase.storage.from("attachments").upload(path, file, {
          contentType: file.type || undefined,
        });
        if (upErr) {
          setError(`${file.name} kunde inte laddas upp.`);
          return;
        }
        uploaded.push({ path, name: file.name, size: file.size, mime_type: file.type || "application/octet-stream" });
      }
      // 2. Spara kommentaren och koppla filerna
      const res = await addComment(taskId, body, uploaded, findMentions(body, people));
      if (res.error) {
        setError(res.error);
        return;
      }
      setBody("");
      setFiles([]);
      await onSaved();
    });

  return (
    <form
      className="border-t border-line px-6 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      <MentionTextarea
        value={body}
        people={people}
        onValueChange={setBody}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
        }}
        placeholder="Skriv en kommentar… @ nämner någon"
        aria-label="Ny kommentar"
        rows={2}
        className="field-sizing-content max-h-48 min-h-14 w-full resize-none rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
      />

      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-1 rounded-md bg-subtle py-0.5 pl-2 pr-1 text-xs">
              <span className="max-w-40 truncate">{f.name}</span>
              <button
                type="button"
                aria-label={`Ta bort ${f.name}`}
                onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                className="rounded p-0.5 text-muted hover:text-ink"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-alert">
          {error}
        </p>
      )}

      <div className="mt-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
        >
          <Paperclip size={14} />
          Bifoga fil
        </button>
        <input ref={picker} type="file" multiple hidden onChange={(e) => addFiles(e.target.files)} />
        <button
          type="submit"
          disabled={pending || (!body.trim() && files.length === 0)}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {pending ? "Sparar…" : "Kommentera"}
        </button>
      </div>
    </form>
  );
}

function formatTime(iso: string, tz: string) {
  return formatInTz(iso, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Öga vid en kommentar om någon (förutom den som skrev) har öppnat ärendet efter att den skrevs. */
function CommentSeen({ comment, detail }: { comment: Comment; detail: TaskDetail }) {
  const seenBy = detail.reads.filter((r) => r.user_id !== comment.author_id && r.seen_at >= comment.created_at);
  if (seenBy.length === 0) return null;
  return <SeenIcon label={`Sedd av ${seenBy.map((r) => r.name ?? "okänd").join(", ")}`} />;
}

/** Reaktioner under en kommentar: de som finns som små piller, plus en knapp för att lägga till. */
function Reactions({ comment, onChange }: { comment: Comment; onChange: (r: Comment["reactions"]) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));

  const toggle = async (emoji: string) => {
    setOpen(false);
    const before = comment.reactions;
    const existing = before.find((r) => r.emoji === emoji);
    const on = !existing?.mine;
    const next = existing
      ? before
          .map((r) => (r.emoji === emoji ? { ...r, count: r.count + (on ? 1 : -1), mine: on } : r))
          .filter((r) => r.count > 0)
      : [...before, { emoji, count: 1, mine: true, names: [] }];
    onChange(next);
    const res = await toggleReaction(comment.id, emoji, on);
    if (res.error) onChange(before);
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {comment.reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          aria-pressed={r.mine}
          title={r.names.join(", ") || undefined}
          onClick={() => toggle(r.emoji)}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
            r.mine ? "border-primary-200 bg-primary-soft text-primary" : "border-line text-ink-2 hover:border-line-strong"
          }`}
        >
          <span aria-hidden>{r.emoji}</span>
          {r.count}
        </button>
      ))}
      <div ref={root} className="relative">
        <button
          type="button"
          aria-label="Reagera"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="grid size-6 place-items-center rounded-full text-muted hover:bg-subtle hover:text-ink"
        >
          <SmilePlus size={14} />
        </button>
        {open && (
          <div role="menu" aria-label="Välj reaktion" className="absolute bottom-full left-0 z-20 mb-1 flex gap-0.5 rounded-full border border-line bg-surface p-1 shadow-lg">
            {REACTION_EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                role="menuitem"
                onClick={() => toggle(e)}
                className="grid size-7 place-items-center rounded-full text-base hover:bg-subtle"
              >
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
