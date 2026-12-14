"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { PageHeader } from "@/components/PageHeader";
import { SearchSelect } from "@/components/SearchSelect";
import { Avatar } from "@/components/AssigneeMenu";
import { addBlock, saveSprintHours, updateBlock } from "@/lib/actions/allocation";
import type { AllocationItem, AllocationPerson, AllocationView, AllocationWeek } from "@/lib/data/allocation";
import { Notice } from "@/components/Notice";
import { useT } from "@/components/LocaleProvider";

/** 7.25 → "7,3", 8 → "8" */
const num = (h: number) => String(Math.round(h * 10) / 10).replace(".", ",");

type Open = { person: AllocationPerson; week: AllocationWeek; rect: DOMRect };

export function AllocationGrid({ view, isAdmin, canManage = isAdmin }: { view: AllocationView; isAdmin: boolean; /** Admin/projektledare planerar; andra ser bara */ canManage?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState<Open | null>(null);
  const [blocking, setBlocking] = useState<{ personId: string; week: string } | null>(null);

  const itemsFor = (personId: string, week: string) => view.cells[personId]?.[week] ?? [];

  return (
    <div className="page">
      <PageHeader title={tr("Allokering & Prognosering")} />
      {view.people.length === 0 ? (
        <p className="text-sm text-muted">{isAdmin ? tr("Inga aktiva personer.") : tr("Ingen allokering att visa.")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="sticky left-0 z-10 bg-surface px-4 py-3 text-left font-normal text-muted">
                  {tr("Person")}
                </th>
                {view.weeks.map((w) => (
                  <th key={w.start} scope="col" className="min-w-[88px] px-2 py-3 text-center font-normal">
                    <div className={w.current ? "font-medium text-primary" : "text-ink-2"}>{tr("v. {n}", { n: w.number })}</div>
                    <div className="text-xs text-muted">{w.label}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.people.map((person) => (
                <tr key={person.id} className="border-b border-line last:border-b-0">
                  <th scope="row" className="sticky left-0 z-10 bg-surface px-4 py-2 text-left font-normal">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={person.full_name ?? person.email} src={person.avatar_url} size="md" />
                      <div className="min-w-0">
                        <div className="truncate text-ink">{person.full_name ?? person.email}</div>
                        <div className="text-xs text-muted">{tr("{n} h/v", { n: num(person.capacity) })}</div>
                      </div>
                    </div>
                  </th>
                  {view.weeks.map((w) => {
                    const items = itemsFor(person.id, w.start);
                    const isOpen = open?.person.id === person.id && open.week.start === w.start;
                    return (
                      <td key={w.start} className="p-1">
                        <Cell
                          total={items.reduce((s, i) => s + i.sprint + i.block, 0)}
                          capacity={person.capacity}
                          active={isOpen}
                          label={tr("{name}, vecka {n}", { name: person.full_name ?? tr("Person"), n: w.number })}
                          onClick={(rect) => setOpen(isOpen ? null : { person, week: w, rect })}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <CellPopover
          key={`${open.person.id}-${open.week.start}`}
          open={open}
          items={itemsFor(open.person.id, open.week.start)}
          projects={view.projects}
          tasks={view.tasks}
          canManage={canManage}
          onBlock={() => {
            setBlocking({ personId: open.person.id, week: open.week.start });
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}

      {canManage && blocking && <BlockDialog view={view} isAdmin={isAdmin} initial={blocking} onClose={() => setBlocking(null)} />}
    </div>
  );
}

function Cell({
  total,
  capacity,
  active,
  label,
  onClick,
}: {
  total: number;
  capacity: number;
  active: boolean;
  label: string;
  onClick: (rect: DOMRect) => void;
}) {
  const tr = useT();
  const ratio = capacity > 0 ? total / capacity : 0;
  const tone =
    ratio > 1.001 ? "bg-alert/15 text-ink font-medium" : ratio >= 0.85 ? "bg-sun-100 text-sun-900" : total > 0 ? "text-ink" : "text-muted";
  const bar = ratio > 1.001 ? "bg-alert" : ratio >= 0.85 ? "bg-sun-700" : "bg-primary-200";

  return (
    <button
      type="button"
      data-alloc-cell
      aria-label={tr("{label}: {n} av {max} timmar", { label, n: num(total), max: num(capacity) })}
      aria-expanded={active}
      onClick={(e) => onClick(e.currentTarget.getBoundingClientRect())}
      className={`relative flex h-12 w-full flex-col items-center justify-center overflow-hidden rounded-md transition-colors hover:bg-subtle ${tone} ${
        active ? "ring-2 ring-primary" : ""
      }`}
    >
      {total > 0 ? (
        <span className="text-lg font-medium tabular-nums">
          {Math.round(ratio * 100)}
          <span className="ml-0.5 text-sm font-normal opacity-60">%</span>
        </span>
      ) : (
        <span aria-hidden>–</span>
      )}
      {total > 0 && (
        <span className="absolute inset-x-2 bottom-1.5 h-0.5 rounded-full bg-line">
          <span className={`block h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        </span>
      )}
    </button>
  );
}


function CellPopover({
  open,
  items,
  projects,
  tasks,
  canManage,
  onBlock,
  onClose,
}: {
  open: Open;
  items: AllocationItem[];
  projects: AllocationView["projects"];
  tasks: AllocationView["tasks"];
  canManage: boolean;
  onBlock: () => void;
  onClose: () => void;
}) {
  const tr = useT();
  const { person, week, rect } = open;
  const ref = useRef<HTMLDivElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useFocusTrap(ref, undefined, "container"); // fokus in i rutan, och tillbaka till cellen när den stängs
  const total = items.reduce((s, i) => s + i.sprint + i.block, 0);
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? tr("Okänt projekt");
  const rows = items.filter((i) => i.sprint > 0 || i.sprintAdjusted || i.blocks.length > 0);

  /**
   * Sätter kundens totala timmar för veckan. Sprinttiden är den rörliga delen: mer tid läggs där
   * (eller på första allokeringen om det inte finns någon sprint), mindre tid tas först från sprinten
   * och sedan från allokeringarna.
   */
  async function setProjectHours(i: AllocationItem, target: number): Promise<{ error?: string }> {
    const blockSum = i.blocks.reduce((s, b) => s + b.hours, 0);
    if (Math.abs(target - (i.sprint + blockSum)) < 0.04) return {};
    const hasSprint = i.sprint > 0 || i.sprintAuto > 0 || i.sprintAdjusted;
    if (target >= blockSum && (hasSprint || i.blocks.length === 0)) return saveSprintHours(person.id, i.projectId, week.start, target - blockSum);
    if (target >= blockSum) return updateBlock(i.blocks[0].id, i.blocks[0].hours + (target - blockSum));
    if (hasSprint && i.sprint > 0) {
      const res = await saveSprintHours(person.id, i.projectId, week.start, 0);
      if (res.error) return res;
    }
    let left = target;
    for (const b of i.blocks) {
      const keep = Math.min(b.hours, left);
      left -= keep;
      if (Math.abs(keep - b.hours) < 0.01) continue;
      const res = await updateBlock(b.id, keep); // 0 tar bort allokeringen
      if (res.error) return res;
    }
    return {};
  }

  // Stäng vid klick utanför, Esc eller när sidan rullas (rutan flyttar sig då)
  useEffect(() => {
    const outside = (e: Event) => !ref.current?.contains(e.target as Node);
    // Klick på en annan ruta byter i stället för att stänga
    const down = (e: MouseEvent) => outside(e) && !(e.target as Element).closest?.("[data-alloc-cell]") && onClose();
    const scroll = (e: Event) => outside(e) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  function run(task: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      const res = await task();
      if (res.error) setError(res.error);
    });
  }

  // Placera under rutan, men inom fönstret
  const width = 380;
  const left = Math.max(16, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 16));
  const below = rect.bottom + 8;
  const style =
    below + 420 > window.innerHeight
      ? { left, bottom: window.innerHeight - rect.top + 8, width, maxHeight: rect.top - 24 }
      : { left, top: below, width, maxHeight: window.innerHeight - below - 16 };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-label={tr("{name}, vecka {n}", { name: person.full_name ?? tr("Person"), n: week.number })}
      style={style}
      className="fixed z-40 overflow-y-auto rounded-xl border border-line bg-surface p-4 shadow-lg"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-medium text-ink">{person.full_name ?? person.email}</div>
          <div className="text-xs text-muted">
            {tr("Vecka {n} · {a} av {b} h", { n: week.number, a: num(total), b: num(person.capacity) })}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={16} />
        </button>
      </div>

      {rows.length > 0 && (
        <ul className="mt-4">
          {/* En rad per kund: uträknad sprinttid och allokerad tid läggs ihop */}
          {rows.map((i) => {
            const name = nameOf(i.projectId);
            const hours = i.sprint + i.block;
            const details = i.blocks.flatMap((b) => [b.taskId ? tasks.find((t) => t.id === b.taskId)?.label : null, b.note]).filter(Boolean);
            const removable = i.blocks.length > 0 || i.sprint > 0;
            return (
              <li key={i.projectId} className="flex items-center gap-2 border-t border-line py-2 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-ink">{name}</div>
                  {details.map((d, n) => (
                    <div key={n} className="truncate text-xs text-muted">{d}</div>
                  ))}
                </div>
                <HoursInput
                  key={hours}
                  value={hours}
                  label={tr("Timmar för {name}", { name })}
                  disabled={pending || !canManage}
                  onSave={(h) => run(() => setProjectHours(i, h))}
                />
                <span className="text-xs text-muted">h</span>
                {canManage && i.sprintAdjusted && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => saveSprintHours(person.id, i.projectId, week.start, null))}
                    aria-label={tr("Återställ till automatisk fördelning")}
                    title={tr("Återställ ({n} h)", { n: num(i.sprintAuto + i.block) })}
                    className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink disabled:text-disabled-ink"
                  >
                    <RotateCcw size={14} />
                  </button>
                )}
                {canManage &&
                  (removable ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => setProjectHours(i, 0))}
                      aria-label={tr("Ta bort allokering för {name}", { name })}
                      className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink disabled:text-disabled-ink"
                    >
                      <Trash2 size={14} />
                    </button>
                  ) : (
                    <span className="size-[22px]" aria-hidden />
                  ))}
              </li>
            );
          })}
        </ul>
      )}

      {rows.length === 0 && <p className="mt-4 text-sm text-muted">{tr("Inget planerat den här veckan.")}</p>}

      {error && <Notice tone="error" className="mt-3">{error}</Notice>}

      {canManage && (
        <button
          type="button"
          onClick={onBlock}
          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink hover:bg-subtle"
        >
          <Plus size={14} aria-hidden /> {tr("Allokera tid")}
        </button>
      )}
    </div>
  );
}

/** Allokera tid: projekt, kommentar, timmar per vecka och en eller flera veckor. */
function BlockDialog({
  view,
  isAdmin,
  initial,
  onClose,
}: {
  view: AllocationView;
  isAdmin: boolean;
  initial: { personId: string; week: string };
  onClose: () => void;
}) {
  const tr = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [personId, setPersonId] = useState(initial.personId);
  const [projectId, setProjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [note, setNote] = useState("");
  const [hours, setHours] = useState("");
  const [from, setFrom] = useState(initial.week);
  const [to, setTo] = useState(initial.week);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const starts = view.weeks.map((w) => w.start);
  const chosen = starts.filter((w) => w >= from && w <= to);

  function submit() {
    const h = Number(hours.replace(",", "."));
    if (!personId) return setError(tr("Välj person."));
    if (!projectId) return setError(tr("Välj ett projekt."));
    if (!(h > 0)) return setError(tr("Ange timmar per vecka."));
    if (chosen.length === 0) return setError(tr("Slutveckan kan inte vara före startveckan."));
    setError(null);
    startTransition(async () => {
      const res = await addBlock({ userId: personId, projectId, weeks: chosen, hoursPerWeek: h, note, taskId: taskId || null });
      if (res.error) setError(res.error);
      else onClose();
    });
  }

  const weekLabel = (w: AllocationWeek) => `${tr("v. {n}", { n: w.number })} · ${w.label}`;
  const field = "w-full rounded-lg border border-line bg-transparent px-3 py-2 outline-none focus:border-primary";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={tr("Allokera tid")} tabIndex={-1} className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-lg">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-medium text-ink">{tr("Allokera tid")}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {isAdmin && (
            <SearchSelect
              label={tr("Person")}
              placeholder={tr("Välj person…")}
              options={view.people.map((p) => ({ value: p.id, label: p.full_name ?? p.email ?? tr("Person") }))}
              value={personId}
              onChange={setPersonId}
              disabled={pending}
            />
          )}
          <SearchSelect
            label={tr("Kund")}
            placeholder={tr("Välj projekt…")}
            options={view.projects.map((p) => ({ value: p.id, label: p.name }))}
            value={projectId}
            onChange={(v) => {
              setProjectId(v);
              setTaskId("");
            }}
            disabled={pending}
          />
          {projectId && (
            <SearchSelect
              label={tr("Ärende (valfritt)")}
              placeholder={tr("Inget ärende")}
              options={view.tasks.filter((t) => t.projectId === projectId).map((t) => ({ value: t.id, label: t.label }))}
              value={taskId}
              onChange={setTaskId}
              disabled={pending}
            />
          )}
          <label className="block text-sm text-ink-2">
            {tr("Kommentar")}
            <input
              value={note}
              maxLength={300}
              disabled={pending}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr("t.ex. Workshop med kund")}
              className={`mt-1 ${field} placeholder:text-muted`}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm text-ink-2">
              {tr("Från vecka")}
              <select
                value={from}
                disabled={pending}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (to < e.target.value) setTo(e.target.value);
                }}
                className={`mt-1 ${field}`}
              >
                {view.weeks.map((w) => (
                  <option key={w.start} value={w.start}>
                    {weekLabel(w)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-ink-2">
              {tr("Till och med")}
              <select value={to} disabled={pending} onChange={(e) => setTo(e.target.value)} className={`mt-1 ${field}`}>
                {view.weeks
                  .filter((w) => w.start >= from)
                  .map((w) => (
                    <option key={w.start} value={w.start}>
                      {weekLabel(w)}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <label className="block text-sm text-ink-2">
            {tr("Timmar per vecka")}
            <input
              inputMode="decimal"
              value={hours}
              disabled={pending}
              onChange={(e) => setHours(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder={tr("t.ex. 8")}
              className={`mt-1 ${field} placeholder:text-muted`}
            />
          </label>
        </div>

        {error && <Notice tone="error" className="mt-4">{error}</Notice>}

        <div className="mt-6 flex items-center justify-between gap-3">
          <span className="text-xs text-muted">
            {chosen.length > 1 ? tr("{n} veckor", { n: chosen.length }) : chosen.length === 1 ? tr("1 vecka") : ""}
            {chosen.length > 0 && Number(hours.replace(",", ".")) > 0 ? ` · ${tr("{n} h totalt", { n: num(chosen.length * Number(hours.replace(",", "."))) })}` : ""}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-subtle">
              {tr("Avbryt")}
            </button>
            <button
              aria-busy={pending}
              type="button"
              onClick={submit}
              disabled={pending}
              className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {pending ? tr("Sparar…") : tr("Allokera")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Timmar som går att ändra direkt i listan. Sparas med Enter eller när fältet lämnas. */
/** Timmar som går att skriva in direkt i raden. Sparas när fältet lämnas eller med Enter. */
function HoursInput({ value, label, disabled, onSave }: { value: number; label: string; disabled: boolean; onSave: (hours: number) => void }) {
  const [text, setText] = useState(value > 0 ? num(value) : "");

  function commit() {
    const hours = text.trim() === "" ? 0 : Number(text.replace(",", "."));
    if (!Number.isFinite(hours) || hours < 0) return setText(value > 0 ? num(value) : "");
    if (Math.abs(hours - value) > 0.04) onSave(hours);
  }

  return (
    <input
      inputMode="decimal"
      aria-label={label}
      value={text}
      placeholder="0"
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="w-14 rounded-md border border-transparent px-1.5 py-0.5 text-right text-ink outline-none placeholder:text-muted hover:border-line focus:border-primary"
    />
  );
}
