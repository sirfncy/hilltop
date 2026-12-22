"use client";

import { taskAhead } from "@/lib/ahead";
import { notifyTimeSaved } from "@/lib/timeSaved";
import { notifyTimersChanged } from "@/lib/dockEvents";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowDownUp, Bell, BellRing, Check, ChevronDown, CornerLeftUp, FileText, Link2, KanbanSquare, MessageCircle, Pause, Paperclip, Pencil, Play, Plus, Timer, Trash2, X } from "lucide-react";
import {
  addComment,
  discardTaskTimer,
  notifyMentions,
  pauseTaskTimer,
  quickLogTime,
  setTaskWatching,
  startTaskTimer,
  stopTaskTimer,
  type TaskPatch,
  type UploadedFile,
} from "@/lib/actions/tasks";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { EpicColor } from "@/lib/epicColors";
import { type BoardCard, type Comment, type Epic, type Person, type StatusColumn, type SupportInfo, type SupportType, type TaskDetail, type TaskRef } from "@/lib/types";
import { AssigneeMenu, Avatar, AvatarStack } from "./AssigneeMenu";
import { HoursField, isQuarter, parseHours } from "./HoursField";
import { formatHours } from "@/lib/format";
import { EpicMenu } from "./EpicMenu";
import { SeenIcon, formatSeen } from "./Seen";
import { AiBadge, AiEstimateMark, Lightbox, MentionText, PRIORITY_LABEL, PriorityIcon, PriorityMenu, findMentions } from "./TaskBits";
import { SlaBadge, SupportMark, SupportTypeMenu } from "./SupportBits";
import { setSupportType } from "@/lib/actions/support";
import { customerStatus } from "@/lib/support";
import { Reactions } from "./Reactions";
import { TaskChip } from "./TaskChip";
import { CommentEditor, type CommentEditorHandle } from "./CommentEditor";
import { Checklist, DeadlineInput, LinkedTasks, Subtasks } from "./TaskSections";
import { HistoryLine, describeEvent } from "./TaskHistory";
import { PanelSkeleton, Skeleton } from "./Skeletons";
import { AddMenu, TaskLinks, type AddKind } from "./TaskLinks";
import { useTimeZone } from "./TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";
import { dateLocale, type Locale } from "@/lib/i18n";
import { useLocale, useT } from "./LocaleProvider";
import { setTaskRelease } from "@/lib/actions/releases";
import { CodeSection, ReleaseSelect } from "./TaskCode";
import { answersInOrder, read } from "@/lib/read";
import { actionErrorText, safeAction } from "@/lib/safeAction";
import { useConfirmClick } from "@/lib/hooks/useConfirmClick";
import { readDraft, saveDraft } from "@/lib/commentDrafts";
import { Notice } from "./Notice";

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
  onPatch: onPatchProp,
  onMove: onMoveProp,
  onClose: onCloseProp,
  onOpenTask,
  onDetail,
  onSetSprint,
  meId = null,
  canLogTime = true,
  supportEditable = true,
}: {
  card: BoardCard;
  /** Språk (används inte längre – panelen läser språket själv via useLocale) */
  locale?: Locale;
  people: Person[];
  epics: Epic[];
  onCreateEpic: (name: string, color: EpicColor) => Promise<Epic | null>;
  /** Sparar ändringen. Svarar med felmeddelandet om det inte gick (kortet är då återställt) */
  onPatch: (patch: TaskPatch) => Promise<string | undefined>;
  /** Byter status (= kolumn på brädet) */
  onMove: (column: StatusColumn) => Promise<string | undefined>;
  onClose: () => void;
  /** Öppna ett annat ärende i panelen (deluppgift, länkat ärende, huvudärende) */
  onOpenTask?: (ref: TaskRef) => void;
  /** Anropas när ärendets uppgifter har hämtats */
  onDetail?: (detail: TaskDetail) => void;
  /** Flytta ärendet till en sprint (aktiv sprint = brädet) */
  onSetSprint?: (sprintId: string | null) => Promise<string | undefined>;
  /** Den inloggades id – förvald person på nya deluppgifter */
  meId?: string | null;
  /** Kunder kan se nedlagd tid men inte registrera själva */
  canLogTime?: boolean;
  /** false = kunden: supportfälten visas men går inte att ändra */
  supportEditable?: boolean;
}) {
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const tz = useTimeZone();
  const locale = useLocale();
  const tr = useT();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  // Kundens vy av sitt supportärende: läsa, kommentera och rätta text – inte planera
  const customerView = !supportEditable && !!card.support;
  // Måltid och tidsstämplar tas från kortet: det läses om efter varje ändring (prio, status),
  // medan detaljerna bara läses när panelen öppnas och annars skulle visa gammal svarstid.
  const supportInfo = detail?.support
    ? card.support
      ? {
          ...detail.support,
          sla_due_at: card.support.sla_due_at,
          first_response_at: card.support.first_response_at,
          started_at: card.support.started_at,
          resolved_at: card.support.resolved_at,
          triage_note: card.support.triage_note ?? detail.support.triage_note,
        }
      : detail.support
    : card.support;
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [image, setImage] = useState<{ src: string; name: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Vad plus-menyn håller på att lägga till (deluppgift, checklista, länk …)
  const [adding, setAdding] = useState<AddKind | null>(null);
  const [newestFirst, setNewestFirst] = useState(false);
  const scrollToNew = useRef(false);
  // Snabbregistrering av tid direkt på kortet (ersätter stapeln med ett fält + spara)
  const [quickEntry, setQuickEntry] = useState(false);
  const [quickHours, setQuickHours] = useState("");
  const [quickSubproject, setQuickSubproject] = useState("");
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  // Nyss loggad tid, tills sidan har hämtat om ärendet (då ingår den redan i card.time_spent)
  const [logged, setLogged] = useState({ base: card.time_spent, hours: 0 });
  const loggedHours = logged.base === card.time_spent ? logged.hours : 0;
  const createdAt = detail?.created_at ?? card.created_at ?? null;
  const spentHours = card.time_spent + loggedHours;
  const hasEstimate = card.estimate_hours != null && card.estimate_hours > 0;
  const overEstimate = card.estimate_hours != null && spentHours > card.estimate_hours;
  const quickInput = useRef<HTMLInputElement>(null);

  // Löpande klocka på ärendet (starta/pausa/logga)
  const timer = detail?.active_timer ?? null;
  const [timerBusy, setTimerBusy] = useState(false);
  const [stoppingTimer, setStoppingTimer] = useState(false);
  const { asking: askingDiscard, confirm: confirmDiscard } = useConfirmClick();
  const [timerSubproject, setTimerSubproject] = useState("");
  const [now, setNow] = useState(() => Date.now());

  // Byter panelen ärende (deluppgift, länkat ärende …)? Börja om – inget ska följa med från förra ärendet.
  const [shownId, setShownId] = useState(card.id);
  // Något i panelen gick inte att spara – visas överst, eftersom listans eget fel ligger bakom panelen
  const [saveError, setSaveError] = useState<string | null>(null);
  if (shownId !== card.id) {
    setShownId(card.id);
    setDetail(null);
    setLoading(isSupabaseConfigured);
    setAdding(null);
    setSaveError(null);
    setQuickEntry(false);
    setQuickHours("");
    setQuickSubproject("");
    setQuickError(null);
    setLogged({ base: card.time_spent, hours: 0 });
    setStoppingTimer(false);
    setTimerSubproject("");
  }

  useEffect(() => {
    if (timer?.status !== "running") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [timer?.status]);

  const elapsedSeconds = timer
    ? timer.accumulated_seconds + (timer.status === "running" && timer.started_at && now ? Math.max(0, (now - new Date(timer.started_at).getTime()) / 1000) : 0)
    : 0;

  const handleStartTimer = async () => {
    await timerAction(() => startTaskTimer(card.id));
  };

  /**
   * Kör en klock-åtgärd: knapparna låses tills ärendet är hämtat på nytt (annars går det att trycka på
   * den gamla klockans knappar) och låses alltid upp igen, även om nätet försvinner.
   */
  const timerAction = async (run: () => Promise<{ error?: string }>) => {
    setTimerBusy(true);
    try {
      const res = await safeAction(run());
      if (res.error) setQuickError(res.error);
      notifyTimersChanged();
      await reload();
      return !res.error;
    } catch {
      setQuickError(tr("Något gick fel. Försök igen."));
      return false;
    } finally {
      setTimerBusy(false);
    }
  };

  const handlePauseTimer = async () => {
    await timerAction(() => pauseTaskTimer(card.id));
  };

  const handleStopTimer = async (subprojectId: string = timerSubproject) => {
    if (!(await timerAction(() => stopTaskTimer(card.id, subprojectId || null)))) return;
    notifyTimeSaved();
    setStoppingTimer(false);
    setTimerSubproject("");
    setQuickError(null);
  };

  const handleStopOrAskSubproject = () => {
    // Valdes projektet redan när klockan startades loggas tiden direkt
    // Projekt väljs efter Klar – valet i listan sparar tiden direkt
    if ((detail?.subprojects.length ?? 0) > 1) setStoppingTimer(true);
    else handleStopTimer();
  };

  const closeQuickEntry = () => {
    setQuickEntry(false);
    setQuickHours("");
    setQuickSubproject("");
    setQuickError(null);
  };


  const handleDiscardTimer = async () => {
    await timerAction(() => discardTaskTimer(card.id));
    setStoppingTimer(false);
  };

  useEffect(() => {
    if (quickEntry) {
      quickInput.current?.focus();
      quickInput.current?.select();
    }
  }, [quickEntry]);

  const saveQuickTime = async () => {
    const hours = parseHours(quickHours);
    if (hours == null || hours <= 0) return setQuickError(tr("Skriv hur lång tid det tog, t.ex. 1,5 eller 1:30."));
    if (!isQuarter(hours)) return setQuickError(tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …"));
    if ((detail?.subprojects.length ?? 0) > 1 && !quickSubproject) return setQuickError(tr("Välj vilket projekt tiden gäller."));
    setQuickError(null);
    setQuickSaving(true);
    // Låses alltid upp igen, även om nätet försvinner mitt i sparningen
    const res = await safeAction(quickLogTime(card.id, hours, quickSubproject || null));
    setQuickSaving(false);
    if (res.error) return setQuickError(res.error);
    notifyTimeSaved();
    setLogged((l) => ({ base: card.time_spent, hours: (l.base === card.time_spent ? l.hours : 0) + hours }));
    setQuickEntry(false);
    setQuickHours("");
    setQuickSubproject("");
  };

  // Gäller fortfarande samma ärende när svaret kommer? (annars hamnar fel ärendes detaljer i panelen)
  const currentId = useRef(card.id);
  useEffect(() => {
    currentId.current = card.id;
  }, [card.id]);
  // Senaste mottagaren av hämtade uppgifter (byts varje rendering – ska inte starta om hämtningen)
  const onDetailRef = useRef(onDetail);
  useEffect(() => {
    onDetailRef.current = onDetail;
  });
  /** Visar felet i panelen om ändringen inte gick att spara (och om samma ärende fortfarande visas). */
  const shown = async (saving: Promise<string | undefined>) => {
    const id = card.id;
    const failed = await saving;
    if (currentId.current === id) setSaveError(failed ?? null);
    return failed;
  };
  const onPatch = (patch: TaskPatch) => shown(onPatchProp(patch));
  const onMove = async (column: StatusColumn) => void (await shown(onMoveProp(column)));
  const [askInOrder] = useState(answersInOrder);
  const reload = async () => {
    const id = card.id;
    const isNewer = askInOrder();
    const d = await read("getTaskDetail", id).catch(() => null);
    if (d && currentId.current === id && isNewer()) {
      setDetail(d);
      onDetailRef.current?.(d);
    }
  };

  useEffect(() => {
    let alive = true;
    const isNewer = askInOrder();
    // Oftast hämtades ärendet redan när pekaren stannade på det. Annars: ett anrop som hämtar och markerar det som sett
    const early = taskAhead.take(card.id);
    if (early) void read("markTaskSeen", card.id).catch(() => {});
    (early ?? read("getTaskDetail", card.id, { markSeen: true }))
      .then((d) => {
        if (!alive || !isNewer()) return;
        setDetail(d);
        if (d) onDetailRef.current?.(d);
      })
      .catch((e) => console.error("getTaskDetail:", e))
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [card.id, askInOrder]);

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

  return (
    <>
      <Slideover onClose={onClose} closing={closing} label={card.title} width={960}>
        <header className="flex items-center gap-2 border-b border-line px-4 py-3 sm:px-6">
          {card.key && <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{card.key}</span>}
          <span className="truncate text-xs text-muted">{detail?.project_name}</span>
          {(detail?.ai_generated ?? card.ai_generated) && <AiBadge withLabel />}
          {(detail?.support ?? card.support) && <SupportMark withLabel />}
          {detail && (
            <WatchButton
              className="ml-auto"
              watching={detail.watching}
              watchers={detail.watchers}
              onChange={async (on) => {
                const before = detail;
                setDetail((d) => (d ? { ...d, watching: on, watchers: on ? [...d.watchers, { id: meId ?? "me", name: tr("Du") }] : d.watchers.filter((w) => w.id !== meId) } : d));
                const res = await safeAction(setTaskWatching(card.id, on));
                setSaveError(res.error ?? null);
                if (res.error) setDetail((d) => (d?.id === before.id ? { ...d, watching: before.watching, watchers: before.watchers } : d));
                else await reload();
              }}
            />
          )}
          <CopyLinkButton className={detail ? "" : "ml-auto"} projectId={card.project_id} taskId={card.id} />
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Stäng")}
            className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
          >
            <X size={18} />
          </button>
        </header>
        {saveError && (
          <Notice tone="error" className="mx-4 mt-3 sm:mx-6">
            {saveError}
          </Notice>
        )}

        {/* Mobil: en enda kolumn som rullar i sin helhet (fälten under texten). Större skärmar: två kolumner med egen scroll. */}
        <div className="flex max-h-full min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
          {/* Vänster kolumn: titel, beskrivning, deluppgifter/checklista/länkar, sen kommentarerna – egen scroll */}
          <div className="flex min-w-0 flex-col md:flex-1 md:border-r md:border-line">
            <div ref={scroller} className="px-4 py-5 sm:px-6 md:flex-1 md:overflow-y-auto">
              {detail?.parent && (
                <div {...taskAhead.hover(detail.parent.id)} className="mb-2 flex max-w-full items-center gap-2 text-xs text-muted">
                  <CornerLeftUp size={12} className="shrink-0" aria-hidden />
                  <span className="shrink-0">{tr("Deluppgift till")}</span>
                  <TaskChip title={detail.parent.title} taskKey={detail.parent.key} status={detail.parent.status} onClick={() => onOpenTask?.(detail.parent!)} />
                </div>
              )}
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <EditableTitle key={card.id} value={card.title} onSave={async (title) => void (await onPatch({ title }))} />
                </div>
                {/* Kunden kan inte lägga till länkar, deluppgifter m.m. på sitt supportärende (databasen sparar dem inte) */}
                {!customerView && (
                  <div className="mt-0.5">
                    <AddMenu figmaUrl={detail?.figma_url ?? null} canSubtask={!detail?.parent} onPick={setAdding} />
                  </div>
                )}
              </div>
              {detail && (
                <TaskLinks
                  key={card.id}
                  taskId={card.id}
                  figmaUrl={detail.figma_url}
                  documents={detail.documents}
                  readOnly={customerView}
                  adding={adding === "figma" || adding === "doc" ? adding : null}
                  onAddingChange={() => setAdding(null)}
                  onFigmaChange={async (figma_url) => {
                    const { id, figma_url: before } = detail;
                    setDetail((d) => (d ? { ...d, figma_url } : d));
                    const failed = await onPatchProp({ figma_url });
                    if (failed) setDetail((d) => (d?.id === id ? { ...d, figma_url: before } : d));
                    return failed;
                  }}
                  onDocumentsChange={(documents) => setDetail((d) => (d ? { ...d, documents } : d))}
                />
              )}

              <section className="mt-6">
                <h3 className="text-sm font-medium text-ink">{tr("Beskrivning")}</h3>
                {loading ? (
                  <Skeleton className="mt-2 h-32 w-full rounded-lg bg-subtle" />
                ) : (
                  <Description
                    key={detail?.id ?? "none"}
                    value={detail?.description ?? ""}
                    disabled={!detail}
                    people={people}
                    taskId={card.id}
                    onSave={async (description) => {
                      const before = new Set(findMentions(detail?.description ?? "", people));
                      const failed = await onPatchProp({ description: description || null });
                      if (failed) return failed;
                      setDetail((d) => (d?.id === detail?.id && d ? { ...d, description } : d));
                      const added = findMentions(description, people).filter((id) => !before.has(id));
                      if (added.length) await safeAction(notifyMentions(card.id, added, "en beskrivning"));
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
                  <h3 className="text-sm font-medium text-ink">
                    {tr("Kommentarer")} {detail && detail.comments.length > 0 && <span>· {detail.comments.length}</span>}
                  </h3>
                  {detail && detail.comments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setNewestFirst((v) => !v)}
                      className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
                    >
                      <ArrowDownUp size={12} aria-hidden />
                      {newestFirst ? tr("Senaste först") : tr("Senaste sist")}
                    </button>
                  )}
                </div>
                {loading ? (
                  <div className="mt-4"><PanelSkeleton /></div>
                ) : !detail ? (
                  <p className="mt-3 text-sm text-muted">
                    {isSupabaseConfigured
                      ? tr("Ärendet kunde inte hämtas. Stäng panelen och försök igen.")
                      : tr("Kommentarer finns när Supabase är kopplat.")}
                  </p>
                ) : detail.comments.length === 0 ? (
                  <div className="mt-3 flex flex-col items-center gap-3 rounded-xl border border-dashed border-line px-4 py-10 text-center">
                    {/* Samma svävande ikon med ring som de andra tomma lägena (Inbox, Support) */}
                    <span className="relative grid size-11 place-items-center" aria-hidden>
                      <span className="absolute inset-0 rounded-xl bg-primary-200 animate-[ring-out_3.2s_ease-out_infinite]" />
                      <span className="relative grid size-11 place-items-center rounded-xl bg-surface text-primary shadow-sm ring-1 ring-line-strong animate-[float-soft_4s_ease-in-out_infinite]">
                        <MessageCircle size={18} />
                      </span>
                    </span>
                    <p className="text-sm text-muted">{tr("Inga kommentarer än.")}</p>
                  </div>
                ) : (
                  <ol className="mt-3 space-y-3">
                    {activityOf(detail, "comments", newestFirst).map((item) =>
                      item.kind !== "comment" ? null : (
                      (() => {
                      const c = item.comment;
                      return (
                      <li key={c.id} data-comment className="flex gap-3 rounded-xl border border-line p-3.5">
                        <Avatar name={c.author_name} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="text-sm font-medium">{c.author_name ?? tr("Okänd")}</span>
                            <time className="text-xs text-muted" dateTime={c.created_at}>
                              {formatTime(c.created_at, tz, locale)}
                            </time>
                            <CommentSeen comment={c} detail={detail} />
                          </div>
                          {c.body && (
                            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">
                              <MentionText text={c.body} people={people} linkTasks />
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
                      );
                      })()
                      ),
                    )}
                  </ol>
                )}
              </section>

              {loading && !customerView && (
                // Historiken medan ärendet hämtas: rubriken och ett par rader med samma mått som de riktiga
                <section className="mt-8" aria-hidden>
                  <h3 className="text-sm font-medium text-ink">{tr("Historik")}</h3>
                  <ol className="mt-3 space-y-2">
                    {["w-48", "w-64", "w-56"].map((w) => (
                      <li key={w} className="flex items-center gap-3">
                        <Skeleton className="size-6 shrink-0 rounded-full" />
                        <Skeleton className={`h-3 max-w-full ${w}`} />
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {detail && !customerView && (
                // Historiken har en egen rubrik och ligger alltid under kommentarerna. Den börjar med att ärendet skapades.
                <section className="mt-8">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-medium text-ink">{tr("Historik")}</h3>
                    {detail.history.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setNewestFirst((v) => !v)}
                        className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
                      >
                        <ArrowDownUp size={12} aria-hidden />
                        {newestFirst ? tr("Senaste först") : tr("Senaste sist")}
                      </button>
                    )}
                  </div>
                  <ol className="mt-3 space-y-2">
                    {activityOf(detail, "history", newestFirst).map((item) =>
                      item.kind === "created" ? (
                        <HistoryLine flush key="created" who={detail.created_by_name} text={tr("skapade ärendet")} at={item.at} />
                      ) : item.kind === "event" ? (
                        <HistoryLine flush key={`e${item.event.id}`} who={item.event.actor_name} text={describeEvent(item.event, tr, locale)} at={item.at} />
                      ) : null,
                    )}
                  </ol>
                </section>
              )}
            </div>

            {detail && (
              <CommentForm
                key={card.id}
                taskId={card.id}
                meId={meId}
                people={people}
                onSaved={async () => {
                  scrollToNew.current = true;
                  await reload();
                }}
              />
            )}
          </div>

          {/* Höger kolumn: status och övriga fält – egen scroll */}
          <div className="shrink-0 border-t border-line px-4 py-5 sm:px-5 md:w-[300px] md:overflow-y-auto md:border-t-0">
            {!customerView && detail && onSetSprint && !detail.parent && card.status !== "done" && detail.active_sprint_id && detail.sprint_id !== detail.active_sprint_id && (
              <button
                type="button"
                onClick={async () => {
                  const { id, active_sprint_id: sprint, sprint_id: before } = detail;
                  setDetail((d) => (d ? { ...d, sprint_id: sprint } : d));
                  if (await shown(onSetSprint(sprint))) setDetail((d) => (d?.id === id ? { ...d, sprint_id: before } : d));
                }}
                className="mb-5 inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle hover:text-ink"
              >
                <KanbanSquare size={13} />
                {tr("Skicka till aktivt bräde")}
              </button>
            )}

            {supportInfo && (
              <SupportFields
                support={supportInfo}
                status={card.status}
                createdAt={detail?.created_at ?? card.created_at}
                editable={supportEditable}
                onType={async (type) => {
                  const before = detail?.support?.type;
                  setDetail((d) => (d?.support ? { ...d, support: { ...d.support, type } } : d));
                  const res = await safeAction(setSupportType(card.id, type));
                  setSaveError(res.error ?? null);
                  if (res.error && before) setDetail((d) => (d?.support && d.id === card.id ? { ...d, support: { ...d.support, type: before } } : d));
                  else await reload();
                }}
              />
            )}

            {customerView ? (
              // Kunden ser läget men ändrar det inte – det sköter teamet
              <div className="space-y-5 text-sm">
                <Field label={tr("Status")}>
                  <span className="text-ink">{tr(customerStatus(card.status))}</span>
                </Field>
                <Field label={tr("Ansvarig")}>
                  {(() => {
                    const person = people.find((p) => p.id === card.assignee_id);
                    return person ? (
                      <span className="flex items-center gap-2">
                        <Avatar name={person.full_name ?? person.email} src={person.avatar_url} />
                        {person.full_name ?? person.email}
                      </span>
                    ) : (
                      <span className="text-ink-2">{tr("Supportteamet")}</span>
                    );
                  })()}
                </Field>
                <Field label={tr("Prioritet")}>
                  <span className="flex items-center gap-2">
                    <PriorityIcon priority={card.priority} />
                    {tr(PRIORITY_LABEL[card.priority])}
                  </span>
                </Field>
              </div>
            ) : (
            <div className="space-y-5 text-sm">
              <Field label={tr("Status")} shortcut="status">
                <StatusMenu
                  columns={detail?.columns ?? []}
                  columnId={card.board_column_id}
                  status={card.status}
                  onChange={onMove}
                />
              </Field>

              <Field label={tr("Tilldelad")} shortcut="assignee">
                <AssigneeMenu
                  people={people}
                  value={card.assignee_id}
                  onChange={async (assignee_id) => {
                    if (!(await onPatch({ assignee_id }))) await reload();
                  }}
                  showName
                />
              </Field>

              {detail && (
                <Field label={tr("Sedd av")}>
                  {detail.reads.length === 0 ? (
                    <span className="text-muted">{tr("Ingen annan ännu")}</span>
                  ) : (
                    <span title={detail.reads.map((r) => `${r.name ?? tr("Okänd")} · ${formatSeen(r.seen_at, tz, locale)}`).join("\n")}>
                      <AvatarStack people={detail.reads.map((r) => ({ name: r.name }))} />
                      <span className="sr-only">{detail.reads.map((r) => `${r.name} ${formatSeen(r.seen_at, tz, locale)}`).join(", ")}</span>
                    </span>
                  )}
                </Field>
              )}

              <Field label={tr("Prioritet")} shortcut="priority">
                <PriorityMenu value={card.priority} onChange={(priority) => onPatch({ priority })} />
              </Field>

              <Field label={tr("Deadline")}>
                <DeadlineInput value={card.due_date} onSave={(due_date) => onPatch({ due_date })} />
              </Field>

              <Field label={tr("Epic")}>
                <EpicMenu
                  epics={epics.filter((e) => e.project_id === card.project_id)}
                  value={card.epic_id}
                  onChange={(epic_id) => onPatch({ epic_id })}
                  onCreate={onCreateEpic}
                />
              </Field>

              {detail && detail.releases.length > 0 && (
                <Field label={tr("Release")} htmlFor="task-release">
                  <ReleaseSelect
                    id="task-release"
                    releases={detail.releases}
                    value={detail.release_id}
                    onChange={async (release_id) => {
                      const { id, release_id: before } = detail;
                      setDetail((d) => (d ? { ...d, release_id } : d));
                      const res = await safeAction(setTaskRelease(card.id, release_id));
                      setSaveError(res.error ?? null);
                      if (res.error) setDetail((d) => (d?.id === id ? { ...d, release_id: before } : d));
                      else await reload();
                    }}
                  />
                </Field>
              )}

              {detail && detail.git.length > 0 && (
                <Field label={tr("Kod")}>
                  <CodeSection links={detail.git} />
                </Field>
              )}

              <Field label={tr("Estimat")} htmlFor="estimate">
                <HoursField
                  id="estimate"
                  key={`${card.id}-${card.estimate_hours}`}
                  initial={card.estimate_hours}
                  onCommit={(estimate_hours) => onPatch({ estimate_hours })}
                  placeholder={tr("t.ex. 1,5 eller 1:15")}
                  className="h-9 w-36 !py-0"
                />
                {card.estimate_by_ai && card.estimate_hours != null && (
                  <span className="mt-1 inline-flex items-center gap-1 text-xs text-muted">
                    <AiEstimateMark />
                    {tr("Uppskattat av Claude")}
                  </span>
                )}
              </Field>

              <Field label={tr("Tid registrerad")}>
                {/* Summan och stapeln står alltid kvar – även medan klockan går eller du fyller i tid */}
                <p className="flex items-baseline gap-1.5">
                  <span className={`font-display text-lg font-medium tabular-nums ${overEstimate ? "text-alert" : ""}`}>{formatHours(spentHours)}</span>
                  {hasEstimate && (
                    <span className="text-sm text-muted">
                      {tr("av")} {formatHours(card.estimate_hours!)}
                    </span>
                  )}
                </p>
                {hasEstimate && (
                  <span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-subtle" aria-hidden>
                    <span
                      className={`bar-grow block h-full rounded-full ${overEstimate ? "bg-alert" : "bg-leaf-700"}`}
                      style={{ width: `${Math.min(100, (spentHours / card.estimate_hours!) * 100)}%` }}
                    />
                  </span>
                )}

                {canLogTime &&
                  (timer ? (
                    // Klockan: en egen ruta med läge, tid och tydliga knappar
                    <div className="mt-3 w-full rounded-lg border border-line bg-subtle/60 p-3">
                      <div className="flex items-center gap-2">
                        <span aria-hidden className={`size-2 shrink-0 rounded-full ${timer.status === "running" ? "bg-leaf-700 animate-pulse" : "bg-line-strong"}`} />
                        <span className="text-xs text-ink-2">{timer.status === "running" ? tr("Klockan går") : tr("Klockan är pausad")}</span>
                        <span className="ml-auto font-display text-xl font-medium tabular-nums" role="timer">
                          {formatElapsed(elapsedSeconds)}
                        </span>
                      </div>
                      {stoppingTimer ? (
                        // Kunden har flera projekt: valet i listan sparar tiden direkt
                        <div className="mt-3 space-y-2">
                          <SubprojectSelect
                            subprojects={detail?.subprojects ?? []}
                            value={timerSubproject}
                            disabled={timerBusy}
                            onChange={(id) => {
                              setTimerSubproject(id);
                              if (id) handleStopTimer(id);
                            }}
                          />
                          <div className="flex justify-end">
                            <button type="button" onClick={() => setStoppingTimer(false)} className="h-9 rounded-md px-3 text-sm font-medium text-ink-2 hover:bg-subtle hover:text-ink">
                              {tr("Avbryt")}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="mt-3 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={handleStopOrAskSubproject}
                              disabled={timerBusy || elapsedSeconds < 60}
                              title={elapsedSeconds < 60 ? tr("Tiden kan sparas när en minut har gått.") : tr("Sparas som närmaste kvart, minst 15 min.")}
                              className="inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
                            >
                              <Check size={15} aria-hidden />
                              {tr("Spara")}
                            </button>
                            <button
                              type="button"
                              onClick={timer.status === "running" ? handlePauseTimer : () => handleStartTimer()}
                              disabled={timerBusy}
                              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-2 text-sm text-ink-2 hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {timer.status === "running" ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                              {timer.status === "running" ? tr("Pausa") : tr("Fortsätt")}
                            </button>
                            <button
                              type="button"
                              onClick={() => confirmDiscard(card.id, () => void handleDiscardTimer())}
                              disabled={timerBusy}
                              aria-label={askingDiscard ? tr("Klicka igen för att ta bort") : tr("Ta bort klockan utan att logga tid")}
                              title={tr("Ta bort klockan utan att logga tid")}
                              className={`grid size-9 shrink-0 place-items-center rounded-md hover:bg-subtle hover:text-alert disabled:cursor-not-allowed disabled:opacity-60 ${askingDiscard ? "bg-subtle text-alert" : "text-muted"}`}
                            >
                              <Trash2 size={15} aria-hidden />
                            </button>
                          </div>
                          {askingDiscard === card.id && <p role="status" className="mt-1.5 text-xs text-alert">{tr("Klicka igen för att ta bort klockan. Tiden loggas inte.")}</p>}
                        </>
                      )}
                    </div>
                  ) : quickEntry ? (
                    <form
                      className="mt-3 w-full space-y-2 rounded-lg border border-line bg-subtle/60 p-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveQuickTime();
                      }}
                    >
                      <HoursField
                        value={quickHours}
                        onChange={(t) => {
                          setQuickHours(t);
                          setQuickError(null);
                        }}
                        inputRef={quickInput}
                        requireQuarters
                        placeholder={tr("t.ex. 1,5")}
                        emptyUnitLabel={tr("h")}
                        className="h-9 min-w-0 flex-1 bg-surface !py-0"
                      />
                      {(detail?.subprojects.length ?? 0) > 1 && (
                        <SubprojectSelect
                          subprojects={detail?.subprojects ?? []}
                          value={quickSubproject}
                          onChange={(v) => {
                            setQuickSubproject(v);
                            setQuickError(null);
                          }}
                        />
                      )}
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        <button type="button" onClick={closeQuickEntry} className="h-9 rounded-md px-3 text-sm font-medium text-ink-2 hover:bg-subtle hover:text-ink">
                          {tr("Avbryt")}
                        </button>
                        <button
                          type="submit"
                          disabled={quickSaving}
                          className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
                        >
                          {quickSaving ? tr("Sparar…") : tr("Spara")}
                        </button>
                      </div>
                    </form>
                  ) : (
                    // Två tydliga val: fyll i tiden själv, eller låt klockan räkna
                    <div className="mt-3 grid w-full grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          // Förvälj projektet du senast registrerade tid på hos kunden
                          setQuickSubproject(detail?.last_subproject_id ?? "");
                          setQuickError(null);
                          setQuickEntry(true);
                        }}
                        aria-label={tr("Lägg till tid")}
                        title={tr("Lägg till tid")}
                        className={TIME_BUTTON}
                      >
                        <Plus size={14} aria-hidden />
                        {tr("Lägg till")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickError(null);
                          handleStartTimer();
                        }}
                        disabled={timerBusy}
                        aria-label={tr("Starta klocka")}
                        title={tr("Starta klocka")}
                        className={TIME_BUTTON}
                      >
                        <Timer size={14} aria-hidden />
                        {tr("Klocka")}
                      </button>
                    </div>
                  ))}
                {quickError && <p role="alert" className="mt-2 text-xs text-alert">{quickError}</p>}
              </Field>

              {/* Vem som skapade ärendet – går inte att ändra. Supportärenden visar det redan som "Rapporterad av". */}
              {loading && !supportInfo && (
                <Field label={tr("Rapportör")}>
                  <span className="inline-flex items-center gap-2" aria-hidden>
                    <Skeleton className="size-5 shrink-0 rounded-full" />
                    <Skeleton className="h-3.5 w-28" />
                  </span>
                </Field>
              )}

              {detail?.created_by_name && !supportInfo?.reporter_name && (
                <Field label={tr("Rapportör")}>
                  <span className="inline-flex items-center gap-2 text-sm">
                    <Avatar name={detail.created_by_name} src={detail.created_by_avatar} size="sm" />
                    {detail.created_by_name}
                  </span>
                </Field>
              )}

              {createdAt && (
                <Field label={tr("Skapad")}>
                  <time dateTime={createdAt} className="text-sm text-ink-2">
                    {formatInTz(createdAt, tz, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }, dateLocale(locale))}
                  </time>
                </Field>
              )}
            </div>
            )}
          </div>
        </div>
      </Slideover>
      {image && <Lightbox src={image.src} name={image.name} onClose={() => setImage(null)} />}
    </>
  );
}

/** De två knapparna under "Tid registrerad": lägg till tid och starta klocka. */
const TIME_BUTTON =
  "inline-flex h-9 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-line px-2 text-sm text-ink-2 transition-colors hover:border-line-strong hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-60";

/** Ett fält i högerspalten: luftig etikett ovanför värdet i stället för ett tätt tabellrutnät. */
/** Supportdelen av ett ärende: typ, svarstid och vem som rapporterade. */
function SupportFields({
  support,
  status,
  createdAt,
  editable,
  onType,
}: {
  support: SupportInfo;
  status: BoardCard["status"];
  createdAt?: string;
  editable: boolean;
  onType: (type: SupportType) => Promise<void>;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = useLocale();
  const when = (iso: string) => formatInTz(iso, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, dateLocale(locale));
  return (
    <section aria-label={tr("Support")} className="mb-6 space-y-4 rounded-lg border border-line bg-subtle/60 p-3.5 text-sm">
      <Field label={tr("Typ")}>
        <SupportTypeMenu value={support.type} onChange={onType} disabled={!editable} />
      </Field>
      {support.sla_due_at && (
        <Field label={tr("Påbörja senast")}>
          <div className="flex flex-wrap items-center gap-2">
            <SlaBadge support={support} status={status} createdAt={createdAt} size="md" />
            <span className="text-xs text-muted">{when(support.sla_due_at)}</span>
          </div>
        </Field>
      )}
      {support.reporter_name && (
        <Field label={tr("Rapporterad av")}>
          <span className="inline-flex items-center gap-2">
            <Avatar name={support.reporter_name} src={support.reporter_avatar} size="sm" />
            {support.reporter_name}
          </span>
        </Field>
      )}
      {support.url && (
        <Field label={tr("Var det händer")}>
          <a href={support.url} target="_blank" rel="noopener noreferrer" className="block truncate text-primary underline-offset-2 hover:underline">
            {support.url.replace(/^https?:\/\//, "")}
          </a>
        </Field>
      )}
      {editable && support.triage_note && (
        <Field label={tr("Sorterat av Claude")}>
          <p className="flex gap-1.5 text-xs leading-relaxed text-ink-2">
            <span className="mt-0.5">
              <AiEstimateMark label="Sorterat av Claude" />
            </span>
            {support.triage_note}
          </p>
        </Field>
      )}
      {(support.started_at || support.resolved_at) && (
        <dl className="grid grid-cols-2 gap-2 text-xs">
          {support.started_at && (
            <div>
              <dt className="text-muted">{tr("Påbörjat")}</dt>
              <dd className="text-ink-2">{when(support.started_at)}</dd>
            </div>
          )}
          {support.resolved_at && (
            <div>
              <dt className="text-muted">{tr("Löst")}</dt>
              <dd className="text-ink-2">{when(support.resolved_at)}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}

function Field({ label, htmlFor, shortcut, children }: { label: string; htmlFor?: string; shortcut?: string; children: React.ReactNode }) {
  return (
    <div data-shortcut={shortcut}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="mb-1 block text-xs text-muted">
          {label}
        </label>
      ) : (
        <div className="mb-1 text-xs text-muted">{label}</div>
      )}
      {/* Samma höjd på varje rad (36 px) – fält, knappar och brickor linjerar */}
      <div className="flex min-h-9 flex-col items-start justify-center">{children}</div>
    </div>
  );
}

/** Kopierar en länk direkt till ärendet (öppnar sidopanelen när den klistras in i webbläsaren). */
function CopyLinkButton({ projectId, taskId, className = "" }: { projectId: string; taskId: string; className?: string }) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        const url = `${window.location.origin}/kunder/${projectId}?arende=${taskId}`;
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      title={tr("Kopiera länk")}
      className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted hover:bg-subtle hover:text-ink ${className}`}
    >
      {copied ? <Check size={14} className="text-primary" aria-hidden /> : <Link2 size={14} aria-hidden />}
      {copied ? tr("Kopierad") : tr("Länk")}
    </button>
  );
}

function EditableTitle({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> }) {
  const tr = useT();
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  // Ändrad av någon annan medan panelen är öppen: visa det nya (annars sparas din gamla kopia över)
  const [seen, setSeen] = useState(value);
  if (seen !== value && !editing) {
    setSeen(value);
    setText(value);
  }
  return (
    <textarea
      value={text}
      rows={1}
      aria-label={tr("Titel")}
      onFocus={() => setEditing(true)}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setEditing(false);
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
  const tr = useT();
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
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={tr("Status: {name}. Byt status", { name: current?.name ?? tr(STATUS_LABEL[status]) })}
        disabled={columns.length === 0}
        onClick={() => setOpen((o) => !o)}
        className={`ml-1.5 inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-shadow enabled:hover:shadow-sm ${tone.tag}`}
      >
        <span className={`size-2 rounded-full ${tone.dot}`} aria-hidden />
        {current?.name ?? tr(STATUS_LABEL[status])}
        {columns.length > 0 && <ChevronDown size={12} className="opacity-60" aria-hidden />}
      </button>

      {open && (
        <ul role="listbox" aria-label={tr("Välj status")} className="absolute left-0 z-30 mt-1 w-52 rounded-lg border border-line bg-surface p-1 shadow-lg">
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
  taskId,
  onSave,
}: {
  value: string;
  disabled: boolean;
  people: Person[];
  taskId: string;
  /** Svarar med felmeddelandet om det inte gick */
  onSave: (v: string) => Promise<string | undefined>;
}) {
  const tr = useT();
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  // Gick inte att spara: texten står kvar i rutan med felet under, så att inget behöver skrivas om
  const [error, setError] = useState<string | null>(null);
  // Ändrad av någon annan medan panelen är öppen: visa det nya (annars sparas din gamla kopia över)
  const [seen, setSeen] = useState(value);
  if (seen !== value && !editing && !error) {
    setSeen(value);
    setText(value);
  }
  const box = "mt-2 w-full rounded-lg border border-line bg-subtle/50 px-3 py-2.5 text-sm leading-relaxed";
  const save = async () => {
    const saved = text.trim();
    setError(saved === value.trim() ? null : ((await onSave(saved)) ?? null));
  };
  // Rutans höjd precis när man klickar: redigeringsfältet blir minst lika högt, så att inget hoppar
  const view = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);

  if (!editing) {
    return (
      <>
      <div ref={view} className={`group relative flex min-h-32 items-start text-left transition-colors ${disabled ? "" : "hover:border-line-strong"} ${box}`}>
        {/* Hela rutan är en knapp som öppnar redigering; ärendekorten ligger ovanpå och går att klicka separat. */}
        <button type="button" disabled={disabled} onClick={() => {
            setHeight(view.current?.offsetHeight);
            setEditing(true);
          }}
          aria-label={tr("Redigera beskrivning")} className="absolute inset-0 rounded-lg" />
        {text.trim() ? (
          <span className="pointer-events-none relative block whitespace-pre-wrap text-ink-2 [&_a]:pointer-events-auto">
            <MentionText text={text} people={people} linkTasks />
          </span>
        ) : (
          <span className="pointer-events-none block text-muted">{tr("Lägg till en beskrivning… Skriv @ för att nämna någon, # för att länka ett ärende")}</span>
        )}
        {!disabled && <Pencil size={13} className="pointer-events-none absolute right-2.5 top-2.5 text-muted opacity-0 group-hover:opacity-100" aria-hidden />}
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-alert">
          {tr("Beskrivningen är inte sparad.")} {error}{" "}
          <button type="button" onClick={save} className="font-medium underline">
            {tr("Försök igen")}
          </button>
        </p>
      )}
      </>
    );
  }

  // Samma fält som för kommentarer: fet, kursiv, listor, citat, @ och #. Knapparna svävar ovanför rutan,
  // så att rutan är lika hög som när den inte redigeras.
  return (
    <CommentEditor
      variant="description"
      minHeight={height}
      initialText={text}
      autoFocus
      people={people}
      excludeTaskId={taskId}
      onChange={setText}
      onSubmit={() => (document.activeElement as HTMLElement | null)?.blur()}
      onBlur={() => {
        setEditing(false);
        void save();
      }}
      placeholder={tr("Lägg till en beskrivning… Skriv @ för att nämna någon, # för att länka ett ärende")}
      label={tr("Beskrivning")}
    />
  );
}

function CommentForm({ taskId, meId, people, onSaved }: { taskId: string; meId: string | null; people: Person[]; onSaved: () => Promise<void> }) {
  const tr = useT();
  // Utkastet ligger kvar om panelen stängs innan kommentaren är skickad
  const [draft] = useState(() => readDraft(meId, taskId));
  const [body, setBody] = useState(draft);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const picker = useRef<HTMLInputElement>(null);
  const editor = useRef<CommentEditorHandle>(null);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const picked = [...list];
    const tooBig = picked.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (tooBig) setError(tr("{name} är större än {mb} MB.", { name: tooBig.name, mb: MAX_FILE_MB }));
    setFiles((prev) => [...prev, ...picked.filter((f) => f.size <= MAX_FILE_MB * 1024 * 1024)]);
  };

  const submit = () => {
    // Cmd/Ctrl+Enter går förbi knappen: samma spärr här, så att en kommentar aldrig skickas två gånger
    if (pending || (!body.trim() && files.length === 0)) return;
    startTransition(async () => {
      setError(null);
      // 1. Ladda upp filerna direkt till Supabase Storage
      // Databasbiblioteket laddas först när något faktiskt laddas upp, så att det inte följer med varje sida
      const uploaded: UploadedFile[] = [];
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        for (const file of files) {
          const safe = file.name.normalize("NFD").replace(/[^\w.\-]+/g, "_");
          const path = `${taskId}/${crypto.randomUUID()}/${safe}`;
          const { error: upErr } = await supabase.storage.from("attachments").upload(path, file, {
            contentType: file.type || undefined,
          });
          if (upErr) {
            setError(tr("{name} kunde inte laddas upp.", { name: file.name }));
            return;
          }
          uploaded.push({ path, name: file.name, size: file.size, mime_type: file.type || "application/octet-stream" });
        }
      } catch (e) {
        setError(actionErrorText(e));
        return;
      }
      // 2. Spara kommentaren och koppla filerna
      const res = await safeAction(addComment(taskId, body, uploaded, findMentions(body, people)));
      if (res.error) {
        setError(res.error);
        return;
      }
      saveDraft(meId, taskId, "");
      setBody("");
      editor.current?.clear();
      setFiles([]);
      await onSaved();
    });
  };

  return (
    <form
      // Alltid längst ner: på mobil följer den med när man rullar, på större skärmar ligger den under kommentarskolumnen
      className="sticky bottom-0 z-10 border-t border-line bg-surface px-4 pb-5 pt-4 sm:px-6"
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
      <CommentEditor
        ref={editor}
        people={people}
        excludeTaskId={taskId}
        initialText={draft}
        onChange={(text) => {
          setBody(text);
          saveDraft(meId, taskId, text);
        }}
        onSubmit={submit}
        placeholder={tr("Skriv en kommentar… @ nämner någon, # länkar ett ärende")}
        label={tr("Ny kommentar")}
      />

      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-1 rounded-md bg-subtle py-0.5 pl-2 pr-1 text-xs">
              <span className="max-w-40 truncate">{f.name}</span>
              <button
                type="button"
                aria-label={tr("Ta bort {name}", { name: f.name })}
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
          {tr("Bifoga fil")}
        </button>
        <input ref={picker} type="file" multiple hidden
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = ""; // annars går samma fil inte att välja igen efter att den tagits bort
          }}
        />
        <button
          aria-busy={pending}
          type="submit"
          disabled={pending || (!body.trim() && files.length === 0)}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {pending ? tr("Sparar…") : tr("Kommentera")}
        </button>
      </div>
    </form>
  );
}

/** Sekunder till en tickande klocka: "12:34" eller "1:02:03" efter en timme. */
function formatElapsed(totalSeconds: number) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

type Activity =
  | { kind: "comment"; at: string; comment: Comment }
  | { kind: "event"; at: string; event: TaskDetail["history"][number] }
  | { kind: "created"; at: string };

/** Kommentarerna eller historiken i tidsordning. Historiken börjar med att ärendet skapades. */
function activityOf(detail: TaskDetail, part: "comments" | "history", newestFirst: boolean): Activity[] {
  const list: Activity[] =
    part === "comments"
      ? detail.comments.map((comment) => ({ kind: "comment", at: comment.created_at, comment }))
      : [{ kind: "created", at: detail.created_at }, ...detail.history.map((event): Activity => ({ kind: "event", at: event.created_at, event }))];
  list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.kind === "created" ? -1 : b.kind === "created" ? 1 : 0));
  return newestFirst ? list.reverse() : list;
}

/** Följ ärendet: klocka i sidhuvudet. Följare får aviseringar om kommentarer och ändringar. */
function WatchButton({
  watching,
  watchers,
  onChange,
  className = "",
}: {
  watching: boolean;
  watchers: { id: string; name: string | null }[];
  onChange: (on: boolean) => Promise<void>;
  className?: string;
}) {
  const tr = useT();
  const [busy, setBusy] = useState(false);
  const names = watchers.map((w) => w.name ?? tr("Okänd")).join(", ");
  const title = watching ? tr("Du följer ärendet och får aviseringar. Klicka för att sluta följa.") : tr("Följ ärendet för att få aviseringar om kommentarer och ändringar");
  return (
    <button
      type="button"
      data-shortcut="watch"
      aria-keyshortcuts="F"
      disabled={busy}
      aria-pressed={watching}
      onClick={async () => {
        setBusy(true);
        await onChange(!watching);
        setBusy(false);
      }}
      title={watchers.length ? `${title}\n${tr("Följs av {names}", { names })}` : title}
      className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium disabled:opacity-60 ${
        watching ? "bg-primary-soft text-primary hover:bg-primary-soft/70" : "text-muted hover:bg-subtle hover:text-ink"
      } ${className}`}
    >
      {watching ? <BellRing size={14} aria-hidden /> : <Bell size={14} aria-hidden />}
      {watching ? tr("Följer") : tr("Följ")}
      {watchers.length > 0 && <span className="tabular-nums opacity-70">{watchers.length}</span>}
    </button>
  );
}

function formatTime(iso: string, tz: string, locale: Locale) {
  return formatInTz(iso, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, dateLocale(locale));
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Öga vid en kommentar om någon (förutom den som skrev) har öppnat ärendet efter att den skrevs. */
function CommentSeen({ comment, detail }: { comment: Comment; detail: TaskDetail }) {
  const tr = useT();
  const seenBy = detail.reads.filter((r) => r.user_id !== comment.author_id && r.seen_at >= comment.created_at);
  if (seenBy.length === 0) return null;
  return <SeenIcon label={tr("Sedd av {names}", { names: seenBy.map((r) => r.name ?? tr("okänd")).join(", ") })} />;
}


/** Projektval i högerspalten: full bredd så att långa projektnamn får plats */
function SubprojectSelect({
  subprojects,
  value,
  onChange,
  disabled,
}: {
  subprojects: { id: string; name: string }[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const tr = useT();
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      aria-label={tr("Projekt")}
      className={`h-9 w-full rounded-md border border-line bg-surface px-2 text-sm outline-none focus:border-primary ${value ? "text-ink" : "text-muted"}`}
    >
      <option value="">{tr("Välj projekt…")}</option>
      {subprojects.map((sp) => (
        <option key={sp.id} value={sp.id}>
          {sp.name}
        </option>
      ))}
    </select>
  );
}
