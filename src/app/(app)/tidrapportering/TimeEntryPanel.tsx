"use client";

import { notifyTimeSaved } from "@/lib/timeSaved";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Plus, Settings, Trash2, X, Zap } from "lucide-react";
import { Segmented } from "@/components/Segmented";
import { parseQuickTime } from "@/lib/quickTime";
import { fmtHours } from "@/lib/format";
import { SearchSelect } from "@/components/SearchSelect";
import { CustomerSelect } from "./CustomerSelect";
import { HoursField, hoursText, isQuarter, parseHours } from "@/components/HoursField";
import { createTimeEntry, deleteTimeEntry, updateTimeEntry } from "@/lib/actions/planner";
import type { ProjectWithTasks, TimeEntry } from "@/lib/data/time";
import type { WorkType } from "@/lib/types";
import { Notice } from "@/components/Notice";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { holidayName } from "@/lib/holidays";
import { safeAction } from "@/lib/safeAction";

/** Snabbt = skriv allt på en rad, Manuellt = de vanliga fälten. Det senaste valet sparas i webbläsaren. */
type Mode = "quick" | "manual";
const MODE_KEY = "hilltop:time-entry-mode";
const subscribeMode = (onChange: () => void) => {
  window.addEventListener(MODE_KEY, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(MODE_KEY, onChange);
    window.removeEventListener("storage", onChange);
  };
};
const readMode = (): Mode => {
  try {
    return localStorage.getItem(MODE_KEY) === "manual" ? "manual" : "quick";
  } catch {
    return "quick";
  }
};
const saveMode = (mode: Mode) => {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Privat läge utan lagring: valet gäller bara tills sidan laddas om
  }
  window.dispatchEvent(new Event(MODE_KEY));
};

type Field = "time" | "project" | "subproject" | "task" | "workType" | "comment";
/** Det som är ifyllt i formuläret just nu: texten i snabbfältet, fälten och vilka fält som valts för hand via en tagg. */
export type QuickDraft = { quick: string; values: Values; pinned: Field[] };
type Values = { projectId: string; taskId: string; subprojectId: string; time: string; comment: string; workTypeId: string };

/** Fältens värden utifrån texten i snabbfältet. Tom text = det som gällde från början. `fixedProject` = kunden är vald för hand, `fixedTime` = tiden är det. */
function fromQuick(text: string, base: Values, projects: ProjectWithTasks[], workTypes: WorkType[], fixedProject?: string, fixedTime = false): Values {
  const parse = (projectId?: string) => parseQuickTime(text, projects, workTypes, { projectId: projectId || undefined, skipHours: fixedTime });
  let q = text.trim() ? parse(fixedProject) : null;
  // Ingen kund i texten, men en gäller redan (förvald eller din enda): leta ärende och projekt hos den
  if (q && !q.projectId && base.projectId) q = parse(base.projectId);
  const projectId = fixedProject ?? q?.projectId ?? base.projectId;
  const sameAsBase = projectId === base.projectId;
  // Texten kan peka ut ett ärende hos en annan kund än den som är vald för hand – ta då inte med det
  const typed = q && q.projectId === projectId ? q : null;
  const only = projects.find((p) => p.id === projectId)?.subprojects;
  return {
    projectId,
    taskId: typed?.taskId ?? (sameAsBase ? base.taskId : ""),
    subprojectId: typed?.subprojectId ?? (sameAsBase ? base.subprojectId : only?.length === 1 ? only[0].id : ""),
    time: q?.hours != null ? hoursText(q.hours) : base.time,
    comment: q?.comment || base.comment,
    workTypeId: q?.workTypeId ?? base.workTypeId,
  };
}

export type PanelStart = {
  date: string;
  /** Finns = ändra den här tidsposten */
  entry?: TimeEntry;
  /** Förvalt projekt/ärende, t.ex. från ett förslag */
  projectId?: string;
  taskId?: string;
};

/** Veckan i rutan: en rad per dag med det som redan är registrerat */
export type QuickWeekDay = { iso: string; hours: number; entries?: TimeEntry[] };

/**
 * Lägg till eller ändra tid. Överst finns snabbfältet: skriv allt på en rad ("1,5h hmh design kontroll av filmer")
 * så fylls fälten under i medan du skriver. Enter sparar.
 *
 * Visas som en dialogruta mitt på skärmen (som sökrutan), eller – med `box` – som hela innehållet i skrivbordsappens lilla fönster vid
 * menyraden (app/snabbtid): där syns snabbfältet och veckan först, de vanliga fälten fälls ut med en knapp,
 * och fönstret står kvar efter att tiden sparats.
 */
export function TimeEntryPanel({
  projects,
  workTypes,
  defaultWorkTypeId,
  start,
  onClose,
  onSaved,
  box,
}: {
  /** Finns = fyll hela fönstret och visa veckan (skrivbordsappens fönster vid menyraden), i stället för dialogruta */
  box?: {
    week: QuickWeekDay[];
    todayISO: string;
    /** En dag valdes i veckan */
    onDay?: (iso: string) => void;
    /** En post öppnas för ändring. `draft` = det som var ifyllt för den nya raden just då. */
    onEdit?: (entry: TimeEntry, draft: QuickDraft) => void;
    /** Posten som ändras togs bort */
    onRemoved?: () => void;
    /** Det som var ifyllt innan en post öppnades för ändring – läggs tillbaka när man är klar med den */
    draft?: QuickDraft | null;
  };
  projects: ProjectWithTasks[];
  workTypes: WorkType[];
  /** Förvald arbetstyp utifrån din arbetsroll */
  defaultWorkTypeId: string | null;
  start: PanelStart;
  onClose: () => void;
  /** Anropas när tiden sparats (inte när panelen bara stängs) */
  onSaved?: () => void;
}) {
  const tr = useT();
  const locale = useLocale();
  const editing = start.entry;
  const [date, setDate] = useState(start.date);
  const singleProject = projects.length === 1 ? projects[0] : null;
  // Det som gällde när panelen öppnades: dit går fälten tillbaka när snabbfältet töms.
  // Kalenderns rubrik (t.ex. "Odd Hill / Bovän") står kvar som kommentar, så att tiden kan ändras utan att skriva något.
  const [base] = useState<Values>(() => ({
    projectId: editing?.project_id ?? start.projectId ?? singleProject?.id ?? "",
    taskId: editing?.task_id ?? start.taskId ?? "",
    subprojectId: editing?.subproject_id ?? (singleProject?.subprojects.length === 1 ? singleProject.subprojects[0].id : ""),
    time: editing ? hoursText(editing.hours) : "",
    comment: editing?.description ?? "",
    workTypeId: editing?.work_type_id ?? defaultWorkTypeId ?? "",
  }));
  // Tillbaka från en ändrad post i fönstret vid menyraden: det du hade skrivit i snabbfältet står kvar och är tolkat
  const [first] = useState(() => (!editing && box?.draft) || { quick: "", values: base, pinned: [] as Field[] });
  const [projectId, setProjectId] = useState(first.values.projectId);
  const [taskId, setTaskId] = useState(first.values.taskId);
  const [subprojectId, setSubprojectId] = useState(first.values.subprojectId);
  const [time, setTime] = useState(first.values.time);
  const [comment, setComment] = useState(first.values.comment);
  const [workTypeId, setWorkTypeId] = useState(first.values.workTypeId);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const hoursInput = useRef<HTMLInputElement>(null);
  const quickInput = useRef<HTMLInputElement>(null);
  const [quick, setQuick] = useState(first.quick);
  // Ny tid: Snabbt (en rad + taggar) eller Manuellt (fälten), det man valde senast. Ändra tid: alltid fälten.
  const mode = useSyncExternalStore<Mode>(subscribeMode, readMode, () => "quick");
  const expanded = Boolean(editing) || mode === "manual";

  // Fält man själv valt via en tagg: dem rör snabbfältet inte längre
  const [pinned, setPinned] = useState<ReadonlySet<Field>>(() => new Set(first.pinned));
  const [menu, setMenu] = useState<{ field: Field; anchor: HTMLElement } | null>(null);

  /** Snabbfältet fyller i fälten under medan man skriver. */
  const typeQuick = (text: string) => {
    setQuick(text);
    setError(null);
    const free = (field: Field) => !pinned.has(field);
    // Kunden styr ärende och projekt: är kunden vald för hand gäller den
    const v = fromQuick(text, base, projects, workTypes, free("project") ? undefined : projectId, !free("time"));
    if (free("project")) setProjectId(v.projectId);
    if (free("task")) setTaskId(v.taskId);
    if (free("subproject")) setSubprojectId(v.subprojectId);
    if (free("time")) setTime(v.time);
    if (free("comment")) setComment(v.comment);
    if (free("workType")) setWorkTypeId(v.workTypeId);
  };

  /** Ett val i en tagg: gäller tills dialogen stängs, vad man än skriver i snabbfältet. */
  const pick = (field: Field, value: string) => {
    setPinned((prev) => {
      const next = new Set(prev).add(field);
      // Ny kund: ärende och projekt hör till den gamla och får väljas (eller tolkas) på nytt
      if (field === "project" && value !== projectId) {
        next.delete("task");
        next.delete("subproject");
      }
      return next;
    });
    setError(null);
    if (field === "project") {
      if (value !== projectId) {
        const subs = projects.find((p) => p.id === value)?.subprojects ?? [];
        setTaskId("");
        setSubprojectId(subs.length === 1 ? subs[0].id : "");
      }
      setProjectId(value);
    } else if (field === "subproject") setSubprojectId(value);
    else if (field === "task") setTaskId(value);
    else if (field === "workType") setWorkTypeId(value);
    else if (field === "time") setTime(value);
    else setComment(value);
  };
  /** Ifyllt för hand i fälten (Manuellt): står kvar även om man byter till Snabbt och börjar skriva där. */
  const pin = (...fields: Field[]) => setPinned((prev) => (fields.every((f) => prev.has(f)) ? prev : new Set([...prev, ...fields])));
  const closeMenu = () => setMenu(null);
  // Fönstret vid menyraden: kugghjulet bredvid fältet, där man byter mellan Snabbt och Manuellt
  const [modeMenu, setModeMenu] = useState<HTMLElement | null>(null);

  const project = projects.find((p) => p.id === projectId);
  // En sparad post kan gälla ett gammalt, klart ärende som inte längre finns i listan – visa det ändå
  const listed = project?.tasks ?? [];
  const tasks =
    editing?.task_id && editing.project_id === projectId && !listed.some((t) => t.id === editing.task_id)
      ? [...listed, { id: editing.task_id, key: editing.task_key, title: editing.task_title ?? "", done: true }]
      : listed;
  const subprojects = project?.subprojects ?? [];
  const hours = parseHours(time);
  const quarterOk = hours != null && hours > 0 && isQuarter(hours);
  const locked = Boolean(editing?.locked);
  const weekday = new Date(`${date}T12:00`).toLocaleDateString(dateLocale(locale), { weekday: "long", day: "numeric", month: "long" });

  const fields = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    // Snabbt: börja i snabbfältet. Manuellt: är kunden redan vald börjar du på tiden.
    if (!expanded) quickInput.current?.focus();
    else if (projectId) hoursInput.current?.focus();
    // Fönstret vid menyraden har ingen dialog som sätter fokus: börja i första fältet
    else if (box) fields.current?.querySelector<HTMLElement>("input, textarea, select")?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- när dialogen öppnas och när man byter läge
  }, [expanded]);

  const save = () => {
    const fail = (message: string) => setError(message);
    if (!projectId) return fail(tr("Välj ett projekt."));
    if (subprojects.length && !subprojectId) return fail(tr("Välj vilket projekt tiden gäller."));
    if (hours == null) return fail(tr("Skriv hur lång tid det tog, t.ex. 1,5 eller 1:30."));
    if (!quarterOk) return fail(tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …"));
    if (!taskId && !comment.trim()) return fail(tr("Fyll i antingen ärende eller kommentar."));
    const input = { date, projectId, taskId: taskId || null, subprojectId: subprojectId || null, hours, comment, workTypeId: workTypeId || null };
    startTransition(async () => {
      const res = editing ? await safeAction(updateTimeEntry(editing.id, input)) : await safeAction(createTimeEntry(input));
      if (res.error) return setError(res.error);
      notifyTimeSaved(date);
      onSaved?.();
      if (!box) onClose(); // fönstret vid menyraden står kvar, redo för nästa rad
    });
  };

  const remove = () =>
    startTransition(async () => {
      if (!editing) return;
      const res = await safeAction(deleteTimeEntry(editing.id));
      if (res.error) return setError(res.error);
      notifyTimeSaved(date); // menyraden och veckomålet ska veta om att tid försvann
      if (box) return box.onRemoved?.();
      onClose();
    });

  const workType = workTypes.find((w) => w.id === workTypeId);
  const task = tasks.find((t) => t.id === taskId);
  const chip = (field: Field, label: string, value: string | null | undefined) => (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={menu?.field === field}
      onClick={(e) => {
        const anchor = e.currentTarget;
        setMenu((m) => (m?.field === field ? null : { field, anchor }));
      }}
      className={`inline-flex h-[26px] items-center gap-1 rounded-md border px-2 text-xs transition-colors hover:border-primary ${value ? "border-primary-200 bg-primary-soft/50 text-ink" : "border-dashed border-line-strong text-muted hover:text-ink"}`}
    >
      <span className="text-muted">{label}</span>
      {value && <span className="max-w-48 truncate font-medium">{value}</span>}
    </button>
  );
  const typedHours = parseHours(time);
  const badTime = time.trim() !== "" && (typedHours == null || typedHours < 0 || (typedHours > 0 && !isQuarter(typedHours)));
  /** Kugghjulet i fönstret vid menyraden: byter mellan Snabbt (en rad) och Manuellt (fälten). */
  const gear = (size: string) => (
    <button
      type="button"
      aria-label={tr("Sätt att fylla i")}
      aria-haspopup="menu"
      aria-expanded={Boolean(modeMenu)}
      onClick={(e) => {
        const anchor = e.currentTarget;
        setModeMenu((m) => (m ? null : anchor));
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:border-line-strong hover:text-ink ${size}`}
    >
      <Settings size={16} aria-hidden />
    </button>
  );
  const enterCloses = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      closeMenu();
    }
  };
  const menuBody = () => {
    if (!menu) return null;
    const choose = (field: Field) => (value: string) => {
      pick(field, value);
      closeMenu();
    };
    switch (menu.field) {
      case "time":
        return (
          <div className="p-2" onKeyDown={enterCloses}>
            <HoursField value={time} onChange={(t) => pick("time", t)} requireQuarters className="w-28" />
          </div>
        );
      case "comment":
        return (
          <textarea
            rows={3}
            value={comment}
            onChange={(e) => pick("comment", e.target.value)}
            onKeyDown={enterCloses}
            placeholder={tr("Vad gjorde du?")}
            aria-label={tr("Kommentar")}
            className="block w-full resize-none rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
          />
        );
      case "project":
        return <PickList value={projectId} onPick={choose("project")} options={projects.map((p) => ({ value: p.id, label: p.name, hint: p.code ?? undefined }))} />;
      case "subproject":
        return <PickList value={subprojectId} onPick={choose("subproject")} options={subprojects.map((sp) => ({ value: sp.id, label: sp.name }))} />;
      case "task":
        return (
          <PickList
            value={taskId}
            onPick={choose("task")}
            options={[
              { value: "", label: tr("Inget särskilt ärende") },
              ...tasks.map((t) => ({ value: t.id, label: t.done ? tr("{title} (klar)", { title: t.title }) : t.title, hint: t.key ?? undefined })),
            ]}
          />
        );
      case "workType":
        return (
          <PickList
            value={workTypeId}
            onPick={choose("workType")}
            options={[{ value: "", label: tr("Ingen särskild") }, ...workTypes.map((w) => ({ value: w.id, label: tr(w.name) }))]}
          />
        );
    }
  };
  const weekTotal = box?.week.reduce((sum, d) => sum + d.hours, 0) ?? 0;

  // Fönstret vid menyraden: veckans översikt ligger överst, formuläret under
  const dayEntries = box?.week.find((d) => d.iso === date)?.entries ?? [];
  const weekBox = box && (
    <div className="border-b border-line">
      <ol className="grid grid-cols-7 gap-1 px-3 pt-3">
        {box.week.map((d) => {
          const day = new Date(`${d.iso}T12:00`);
          const selected = d.iso === date;
          const holiday = holidayName(d.iso);
          return (
            <li key={d.iso}>
              <button
                type="button"
                onClick={() => {
                  setDate(d.iso);
                  box.onDay?.(d.iso);
                }}
                aria-pressed={selected}
                title={holiday ? tr(holiday) : undefined}
                className={`flex w-full flex-col items-center gap-0.5 rounded-md px-1 py-1.5 transition-colors ${selected ? "bg-primary text-on-primary" : "hover:bg-subtle"}`}
              >
                <span
                  className={`text-[11px] first-letter:uppercase ${selected ? "" : holiday ? "font-semibold text-epic-red-fg" : d.iso === box.todayISO ? "font-semibold text-primary" : "text-muted"}`}
                >
                  {day.toLocaleDateString(dateLocale(locale), { weekday: "short" }).replace(".", "")}
                </span>
                <span className={`text-sm tabular-nums ${selected ? "font-semibold" : d.hours ? "font-medium text-ink" : "text-muted"}`}>{d.hours ? fmtHours(d.hours).replace(" h", "") : "–"}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 flex items-center justify-between border-t border-line px-6 py-2.5 text-xs text-ink-2">
        <span>{tr("Totalt den här veckan")}</span>
        <span className="text-sm font-semibold tabular-nums text-ink">{fmtHours(weekTotal)}</span>
      </p>
      {dayEntries.length > 0 && (
        // Dagens registrerade poster: tryck på en för att ändra den
        <ul aria-label={tr("Registrerat {date}", { date: weekday })} className="max-h-44 overflow-y-auto border-t border-line px-3 py-1.5">
          {dayEntries.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => box.onEdit?.(e, { quick, values: { projectId, taskId, subprojectId, time, comment, workTypeId }, pinned: [...pinned] })}
                aria-current={editing?.id === e.id ? "true" : undefined}
                aria-label={tr("Ändra {hours} {title}", { hours: fmtHours(e.hours), title: e.task_title ?? e.project_name ?? e.description ?? "" })}
                className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink ${editing?.id === e.id ? "bg-subtle text-ink" : ""}`}
              >
                {(e.task_key ?? e.project_code) && (
                  <span className="shrink-0 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary">{e.task_key ?? e.project_code}</span>
                )}
                <span className="min-w-0 flex-1 truncate">
                  {e.auto ? e.description : (e.task_title ?? e.project_name)}
                  {!e.auto && e.description && <span className="text-muted"> · {e.description}</span>}
                </span>
                <span className="shrink-0 font-medium tabular-nums text-ink">{fmtHours(e.hours)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const content = (
    <>
    {/* Medan en post ändras visas bara den: veckan och de andra posterna kommer tillbaka när du sparar eller avbryter */}
    {!editing && weekBox}
    {/* Fönstret vid menyraden har ingen rubrik för ny tid: fältet ligger direkt under veckans poster */}
    {(!box || editing) && (
    <header className={`flex flex-wrap items-center gap-y-2.5 ${box ? "px-6 pb-0 pt-4" : "border-b border-line px-8 py-4"}`}>
      <div>
        <h2 id="time-entry-title" className="font-display text-lg font-medium">
          {editing ? tr("Ändra tid") : tr("Lägg till tid")}
        </h2>
        <p className="text-xs text-muted first-letter:uppercase">{weekday}</p>
      </div>
      {!editing && (
        // Smal dialog (mobil): växeln hamnar på egen rad under rubriken
        <div className="order-last w-full sm:order-none sm:ml-auto sm:w-auto">
        <Segmented
          label={tr("Sätt att fylla i")}
          size="sm"
          value={mode}
          onChange={saveMode}
          options={[
            { value: "quick", label: tr("Snabbt") },
            { value: "manual", label: tr("Manuellt") },
          ]}
        />
        </div>
      )}
      {!box && (
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className={`${editing ? "ml-auto" : "ml-auto sm:ml-3"} rounded-md p-1 text-muted hover:bg-subtle hover:text-ink`}>
          <X size={18} />
        </button>
      )}
    </header>
    )}

    <form
      className="flex flex-1 flex-col overflow-y-auto"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <fieldset ref={fields} disabled={locked} className={`flex-1 space-y-5 ${box ? "px-6 pb-5 pt-4" : "px-8 pb-6 pt-6"}`}>
        {locked && <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-ink-2">{tr("Tiden ligger på en godkänd faktura och är låst. Prata med kundens projektledare om något behöver ändras.")}</p>}

        {!expanded && (
          <div>
            <div className="flex gap-2">
              <span className="relative block min-w-0 flex-1">
                <Zap size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary" aria-hidden />
                <input
                  aria-label={tr("Snabbregistrera tid")}
                  ref={quickInput}
                  value={quick}
                  onChange={(e) => typeQuick(e.target.value)}
                  autoComplete="off"
                  className="h-[42px] w-full rounded-lg border border-line-strong bg-surface pl-9 pr-3 outline-none transition-colors focus:border-primary"
                />
              </span>
              {box && gear("size-[42px]")}
            </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {chip("time", tr("Tid"), hours != null ? fmtHours(hours) : null)}
                {chip("project", tr("Kund"), project?.name)}
                {subprojects.length > 1 && chip("subproject", tr("Projekt"), subprojects.find((sp) => sp.id === subprojectId)?.name)}
                {tasks.length > 0 && chip("task", tr("Ärende"), task ? (task.key ?? task.title) : null)}
                {chip("workType", tr("Arbetstyp"), workType ? tr(workType.name) : null)}
                {chip("comment", tr("Kommentar"), comment.trim() || null)}
              </div>
            {menu && (
              <ChipMenu anchor={menu.anchor} label={tr("Ändra")} onClose={closeMenu}>
                {menuBody()}
              </ChipMenu>
            )}
          </div>
        )}

        {expanded && box && (
          // Fönstret vid menyraden: fälten tätt, utan rubriker – kund, ärende och arbetstyp, sedan kommentar och tid sida vid sida
          <div className="space-y-2">
            {(!singleProject || !editing) && (
              <div className="flex gap-2">
                <span className="block min-w-0 flex-1">
                  {singleProject ? (
                    <span className="flex h-8 items-center truncate rounded-md bg-subtle px-3 text-sm text-ink-2">{singleProject.name}</span>
                  ) : (
                    <CustomerSelect
                      size="sm"
                      projects={projects}
                      projectId={projectId}
                      subprojectId={subprojectId}
                      onChange={(p, s) => {
                        if (p !== projectId) setTaskId("");
                        setProjectId(p);
                        setSubprojectId(s);
                        pin("project", "subproject");
                        setError(null);
                      }}
                    />
                  )}
                </span>
                {!editing && gear("size-8 rounded-md")}
              </div>
            )}
            {singleProject && subprojects.length > 1 && (
              <select
                value={subprojectId}
                onChange={(e) => (setSubprojectId(e.target.value), pin("subproject"))}
                aria-label={tr("Projekt")}
                className="h-8 w-full rounded-md border border-line bg-surface px-2.5 text-sm outline-none focus:border-primary"
              >
                <option value="">{tr("Projekt")}</option>
                {subprojects.map((sp) => (
                  <option key={sp.id} value={sp.id}>{sp.name}</option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-[3fr_2fr] gap-2">
              <SearchSelect
                key={projectId}
                size="sm"
                label={tr("Ärende")}
                value={taskId}
                onChange={(v) => {
                  setTaskId(v);
                  pin("task");
                  setError(null);
                }}
                disabled={!projectId || tasks.length === 0}
                placeholder={projectId && tasks.length === 0 ? tr("Inga ärenden") : tr("Ärende")}
                emptyLabel={tr("Inget särskilt ärende")}
                options={tasks.map((t) => ({
                  value: t.id,
                  label: t.done ? tr("{title} (klar)", { title: t.title }) : t.title,
                  hint: t.key ?? undefined,
                }))}
              />
              <select
                value={workTypeId}
                onChange={(e) => (setWorkTypeId(e.target.value), pin("workType"))}
                aria-label={tr("Arbetstyp")}
                className={`h-8 w-full rounded-md border border-line bg-surface px-2.5 text-sm outline-none focus:border-primary ${workTypeId ? "" : "text-muted"}`}
              >
                <option value="">{tr("Arbetstyp")}</option>
                {workTypes.map((w) => (
                  <option key={w.id} value={w.id}>{tr(w.name)}</option>
                ))}
              </select>
            </div>
            <div className="flex items-stretch gap-2">
              <textarea
                name="comment"
                rows={2}
                value={comment}
                onChange={(e) => {
                  setComment(e.target.value);
                  pin("comment");
                  setError(null);
                }}
                aria-label={tr("Kommentar")}
                placeholder={tr("Kommentar")}
                className="min-w-0 flex-1 resize-none rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
              />
              <input
                ref={hoursInput}
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                  pin("time");
                  setError(null);
                }}
                inputMode="decimal"
                required
                aria-label={tr("Tid")}
                aria-invalid={badTime || undefined}
                title={badTime ? tr("Bara hela kvartar") : undefined}
                placeholder="0,0"
                className={`w-24 rounded-lg border px-2 text-center font-display text-2xl font-medium outline-none placeholder:text-muted focus:border-primary ${badTime ? "border-alert text-alert" : "border-line"}`}
              />
            </div>
          </div>
        )}

        {expanded && !box && (
        <>

        {!singleProject && (
          <div>
            <span className="block text-xs text-ink-2">{tr("Kund")}</span>
            <span className="mt-1 block">
              <CustomerSelect
                projects={projects}
                projectId={projectId}
                subprojectId={subprojectId}
                onChange={(p, s) => {
                  if (p !== projectId) setTaskId("");
                  setProjectId(p);
                  setSubprojectId(s);
                  pin("project", "subproject");
                  setError(null);
                }}
              />
            </span>
          </div>
        )}

        {singleProject && subprojects.length > 1 && (
          <fieldset>
            <legend className="text-xs text-ink-2">{tr("Projekt")}</legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {subprojects.map((sp) => (
                <label
                  key={sp.id}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus ${
                    subprojectId === sp.id ? "border-primary bg-primary-soft text-primary" : "border-line text-ink-2 hover:bg-subtle"
                  }`}
                >
                  <input
                    type="radio"
                    name="subproject"
                    value={sp.id}
                    checked={subprojectId === sp.id}
                    onChange={() => (setSubprojectId(sp.id), pin("subproject"))}
                    className="sr-only"
                  />
                  {sp.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <label className="block">
          <span className="block text-xs text-ink-2">{tr("Tid")}</span>
          <span className="mt-1 block">
            <HoursField value={time} onChange={(v) => (setTime(v), pin("time"))} inputRef={hoursInput} required requireQuarters />
          </span>
        </label>

        <div>
          <span className="block text-xs text-ink-2">
            {tr("Ärende")} <span className="text-muted">{tr("(krävs om kommentar saknas)")}</span>
          </span>
          <SearchSelect
            key={projectId}
            label={tr("Ärende")}
            value={taskId}
            onChange={(v) => {
              setTaskId(v);
              pin("task");
              setError(null);
            }}
            disabled={!projectId || tasks.length === 0}
            placeholder={projectId ? (tasks.length ? tr("Sök ärende…") : tr("Projektet har inga ärenden")) : tr("Välj projekt först")}
            emptyLabel={tr("Inget särskilt ärende")}
            options={tasks.map((t) => ({
              value: t.id,
              label: t.done ? tr("{title} (klar)", { title: t.title }) : t.title,
              hint: t.key ?? undefined,
            }))}
          />
        </div>

        <label className="block">
          <span className="block text-xs text-ink-2">
            {tr("Kommentar")} <span className="text-muted">{tr("(krävs om ärende saknas)")}</span>
          </span>
          <textarea
            name="comment"
            rows={3}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              pin("comment");
              setError(null);
            }}
            placeholder={tr("Vad gjorde du?")}
            className="mt-1 w-full resize-none rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
          />
        </label>

        <label className="block">
          <span className="block text-xs text-ink-2">{tr("Arbetstyp")}</span>
          <select
            value={workTypeId}
            onChange={(e) => (setWorkTypeId(e.target.value), pin("workType"))}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary"
          >
            <option value="">{tr("Ingen särskild")}</option>
            {workTypes.map((w) => (
              <option key={w.id} value={w.id}>{tr(w.name)}</option>
            ))}
          </select>
        </label>

        </>
        )}

        {modeMenu && (
          <ChipMenu anchor={modeMenu} label={tr("Sätt att fylla i")} onClose={() => setModeMenu(null)}>
            <PickList
              options={[
                { value: "quick", label: tr("Snabbt") },
                { value: "manual", label: tr("Manuellt") },
              ]}
              value={mode}
              onPick={(v) => {
                saveMode(v as Mode);
                setModeMenu(null);
              }}
            />
          </ChipMenu>
        )}

        {error && (
          <Notice tone="error">{error}</Notice>
        )}
      </fieldset>

      <div className={`flex items-center gap-2 border-t border-line py-4 ${box ? "px-6" : "px-8"}`}>
        {editing && !locked && (
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted hover:bg-subtle hover:text-alert disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Trash2 size={15} />
            {tr("Ta bort")}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
          {locked ? tr("Stäng") : tr("Avbryt")}
        </button>
        {!locked && (
          <button
            aria-busy={pending}
            type="submit"
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {!editing && <Plus size={15} />}
            {pending ? tr("Sparar…") : editing ? tr("Spara ändringar") : tr("Spara tid")}
          </button>
        )}
      </div>
    </form>
    </>
  );

  if (box)
    return (
      <div
        className="flex min-h-0 flex-1 flex-col bg-surface text-left"
        onKeyDown={(e) => {
          // En öppen väljare under en tagg stänger sig själv på Esc – då ska inte fönstret också stängas
          if (e.key === "Escape" && !menu && !modeMenu) onClose();
        }}
      >
        {content}
      </div>
    );
  return (
    <CenterDialog onClose={onClose}>{content}</CenterDialog>
  );
}

/** Dialogruta mitt på skärmen, som sökrutan: mörkläggning, Esc stänger och fokus stannar i rutan. */
function CenterDialog({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose, "container");
  return createPortal(
    <>
      <div className="fade-in fixed inset-0 z-[60] scrim-dim" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="time-entry-title"
        className="dialog fixed left-1/2 top-1/2 z-[70] flex max-h-[min(44rem,calc(100dvh-4rem))] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left shadow-2xl outline-none"
      >
        {children}
      </div>
    </>,
    document.body,
  );
}

/**
 * Liten ruta under en tagg (Tid, Kund …) där man väljer eller skriver värdet. Ligger direkt i <body>,
 * så att den inte klipps av dialogrutan. Esc och klick utanför stänger bara den här rutan.
 */
function ChipMenu({ anchor, label, onClose, children }: { anchor: HTMLElement; label: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  const [at] = useState(() => {
    const r = anchor.getBoundingClientRect();
    return { left: Math.max(8, Math.min(r.left, window.innerWidth - 288 - 8)), top: r.bottom + 6 };
  });
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchor.contains(target)) onClose();
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [anchor, onClose]);
  return createPortal(
    <div
      ref={ref}
      data-chip-menu
      role="dialog"
      aria-label={label}
      style={at}
      className="dialog fixed z-[80] w-72 rounded-xl border border-line bg-surface p-1.5 text-left shadow-float"
    >
      {children}
    </div>,
    document.body,
  );
}

/** Lista att välja ur i en tagg. Långa listor får ett sökfält; Enter väljer första träffen. */
function PickList({ options, value, onPick }: { options: { value: string; label: string; hint?: string }[]; value: string; onPick: (value: string) => void }) {
  const tr = useT();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => `${o.hint ?? ""} ${o.label}`.toLowerCase().includes(q)) : options;
  return (
    <>
      {options.length > 6 && (
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && shown[0]) {
              e.preventDefault();
              onPick(shown[0].value);
            }
          }}
          placeholder={tr("Sök…")}
          aria-label={tr("Sök…")}
          className="mb-1 h-[34px] w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-primary"
        />
      )}
      <ul className="max-h-52 overflow-y-auto">
        {shown.map((o) => (
          <li key={o.value}>
            <button
              type="button"
              onClick={() => onPick(o.value)}
              aria-current={o.value === value || undefined}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-subtle ${o.value === value ? "bg-primary-soft/60 font-medium text-ink" : "text-ink-2"}`}
            >
              {o.hint && <span className="shrink-0 text-xs font-medium text-muted">{o.hint}</span>}
              <span className="truncate">{o.label}</span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2.5 py-1.5 text-sm text-muted">{tr("Inga träffar")}</li>}
      </ul>
    </>
  );
}
