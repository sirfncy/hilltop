"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { FolderKanban, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { FilterMenu } from "@/components/FilterMenu";
import { SearchSelect } from "@/components/SearchSelect";
import { Avatar } from "@/components/AssigneeMenu";
import { saveAllocation } from "@/lib/actions/allocation";
import type { AllocationItem, AllocationPerson, AllocationView, AllocationWeek } from "@/lib/data/allocation";
import { Notice } from "@/components/Notice";

/** 7.25 → "7,3", 8 → "8" */
const num = (h: number) => String(Math.round(h * 10) / 10).replace(".", ",");

type Open = { person: AllocationPerson; week: AllocationWeek; rect: DOMRect };

export function AllocationGrid({ view, isAdmin }: { view: AllocationView; isAdmin: boolean }) {
  const [projectFilter, setProjectFilter] = useState("");
  const [open, setOpen] = useState<Open | null>(null);

  const itemsFor = (personId: string, week: string) =>
    (view.cells[personId]?.[week] ?? []).filter((i) => !projectFilter || i.projectId === projectFilter);

  return (
    <div className="page">
      <PageHeader
        title="Allokering"
        actions={
          <FilterMenu
            label="Projekt"
            icon={<FolderKanban size={14} aria-hidden />}
            allLabel="Alla projekt"
            options={view.projects.map((p) => ({ value: p.id, label: p.name, hint: p.code }))}
            value={projectFilter}
            onChange={setProjectFilter}
            searchPlaceholder="Sök projekt…"
          />
        }
      />
      <p className="-mt-5 mb-8 max-w-2xl text-sm text-ink-2">
        {isAdmin ? "Planerade timmar per person och vecka" : "Dina planerade timmar per vecka"} – uppskattningar från sprintar plus
        blockad tid. Klicka på en ruta för att se fördelningen eller blockera tid.
      </p>

      {view.people.length === 0 ? (
        <p className="text-sm text-muted">{isAdmin ? "Inga aktiva personer." : "Ingen allokering att visa."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className="sticky left-0 z-10 bg-surface px-4 py-3 text-left font-normal text-muted">
                  Person
                </th>
                {view.weeks.map((w) => (
                  <th key={w.start} scope="col" className="min-w-[88px] px-2 py-3 text-center font-normal">
                    <div className={w.current ? "font-medium text-primary" : "text-ink-2"}>v. {w.number}</div>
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
                        <div className="text-xs text-muted">{num(person.capacity)} h/v</div>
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
                          label={`${person.full_name ?? "Person"}, vecka ${w.number}`}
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

      <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-sun-100 ring-1 ring-sun-700" /> Nästan full
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-alert/20 ring-1 ring-alert" /> Överbokad
        </span>
      </div>

      {open && (
        <CellPopover
          key={`${open.person.id}-${open.week.start}`}
          open={open}
          items={itemsFor(open.person.id, open.week.start)}
          projects={view.projects}
          onClose={() => setOpen(null)}
        />
      )}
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
  const ratio = capacity > 0 ? total / capacity : 0;
  const tone =
    ratio > 1.001 ? "bg-alert/15 text-ink font-medium" : ratio >= 0.85 ? "bg-sun-100 text-sun-900" : total > 0 ? "text-ink" : "text-muted";
  const bar = ratio > 1.001 ? "bg-alert" : ratio >= 0.85 ? "bg-sun-700" : "bg-primary-200";

  return (
    <button
      type="button"
      data-alloc-cell
      aria-label={`${label}: ${num(total)} av ${num(capacity)} timmar`}
      aria-expanded={active}
      onClick={(e) => onClick(e.currentTarget.getBoundingClientRect())}
      className={`relative flex h-12 w-full flex-col items-center justify-center overflow-hidden rounded-md transition-colors hover:bg-subtle ${tone} ${
        active ? "ring-2 ring-primary" : ""
      }`}
    >
      {total > 0 ? (
        <span>
          {num(total)}
          <span className="ml-0.5 text-xs opacity-60">h</span>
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
  onClose,
}: {
  open: Open;
  items: AllocationItem[];
  projects: AllocationView["projects"];
  onClose: () => void;
}) {
  const { person, week, rect } = open;
  const ref = useRef<HTMLDivElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [newProject, setNewProject] = useState("");
  const [newHours, setNewHours] = useState("");

  const total = items.reduce((s, i) => s + i.sprint + i.block, 0);
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? "Okänt projekt";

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

  function save(projectId: string, hours: number, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await saveAllocation(person.id, projectId, week.start, hours);
      if (res.error) setError(res.error);
      else after?.();
    });
  }

  function addBlock() {
    const hours = Number(newHours.replace(",", "."));
    if (!newProject) return setError("Välj ett projekt.");
    if (!(hours > 0)) return setError("Ange antal timmar.");
    const existing = items.find((i) => i.projectId === newProject)?.block ?? 0;
    save(newProject, existing + hours, () => {
      setNewProject("");
      setNewHours("");
    });
  }

  // Placera under rutan, men inom fönstret
  const width = 360;
  const left = Math.max(16, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 16));
  const below = rect.bottom + 8;
  const style = below + 320 > window.innerHeight ? { left, bottom: window.innerHeight - rect.top + 8, width } : { left, top: below, width };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${person.full_name ?? "Person"}, vecka ${week.number}`}
      style={style}
      className="fixed z-40 rounded-xl border border-line bg-surface p-4 shadow-lg"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-medium text-ink">{person.full_name ?? person.email}</div>
          <div className="text-xs text-muted">
            Vecka {week.number} · {num(total)} av {num(person.capacity)} h
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Stäng" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={16} />
        </button>
      </div>

      {items.length > 0 ? (
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th className="pb-1.5 text-left font-normal">Projekt</th>
              <th className="pb-1.5 text-right font-normal">Sprint</th>
              <th className="pb-1.5 pl-3 text-right font-normal">Blockat</th>
              <th className="w-7" />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.projectId} className="border-t border-line">
                <td className="max-w-0 truncate py-1.5 pr-2 text-ink">{nameOf(i.projectId)}</td>
                <td className="py-1.5 text-right text-ink-2">{i.sprint > 0 ? `${num(i.sprint)} h` : "–"}</td>
                <td className="py-1.5 pl-3 text-right">
                  <BlockInput key={i.block} value={i.block} disabled={pending} onSave={(h) => save(i.projectId, h)} />
                </td>
                <td className="py-1.5 text-right">
                  {i.block > 0 && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => save(i.projectId, 0)}
                      aria-label={`Ta bort blockad tid för ${nameOf(i.projectId)}`}
                      className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink disabled:text-disabled-ink disabled:no-underline"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-4 text-sm text-muted">Inget planerat den här veckan.</p>
      )}

      <div className="mt-4 border-t border-line pt-4">
        <div className="text-xs font-medium text-ink-2">Blockera tid</div>
        <SearchSelect
          label="Projekt"
          placeholder="Välj projekt…"
          options={projects.map((p) => ({ value: p.id, label: p.name }))}
          value={newProject}
          onChange={setNewProject}
          disabled={pending}
        />
        <div className="mt-2 flex items-center gap-2">
          <label className="flex flex-1 items-center gap-2 rounded-lg border border-line px-3 py-2 focus-within:border-primary">
            <input
              inputMode="decimal"
              aria-label="Timmar"
              placeholder="Timmar"
              value={newHours}
              disabled={pending}
              onChange={(e) => setNewHours(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addBlock()}
              className="w-full bg-transparent outline-none placeholder:text-muted"
            />
            <span className="text-muted">h</span>
          </label>
          <button
            type="button"
            onClick={addBlock}
            disabled={pending}
            className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {pending ? "Sparar…" : "Lägg till"}
          </button>
        </div>
        {error && <Notice tone="error" className="mt-2">{error}</Notice>}
      </div>
    </div>
  );
}

/** Timmar som går att ändra direkt i listan. Sparas med Enter eller när fältet lämnas. */
function BlockInput({ value, disabled, onSave }: { value: number; disabled: boolean; onSave: (hours: number) => void }) {
  const [text, setText] = useState(value > 0 ? num(value) : "");

  function commit() {
    const hours = text.trim() === "" ? 0 : Number(text.replace(",", "."));
    if (!Number.isFinite(hours) || hours < 0) return setText(value > 0 ? num(value) : "");
    if (Math.abs(hours - value) > 0.01) onSave(hours);
  }

  return (
    <input
      inputMode="decimal"
      aria-label="Blockade timmar"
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
