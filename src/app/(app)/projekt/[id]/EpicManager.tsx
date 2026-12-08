"use client";

import { useT } from "@/components/LocaleProvider";
import { useEffect, useRef, useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { ColorSwatches, EpicChip } from "@/components/EpicMenu";
import { createEpic, deleteEpic, updateEpic } from "@/lib/actions/tasks";
import { DEFAULT_EPIC_COLOR, epicColor, type EpicColor } from "@/lib/epicColors";
import type { Epic } from "@/lib/types";
import { Notice } from "@/components/Notice";

/**
 * Lista med projektets epics: byt namn, färg eller ta bort (admin/projektledare),
 * och skapa nya (alla).
 */
export function EpicManager({
  projectId,
  epics,
  counts,
  canEdit,
}: {
  projectId: string;
  epics: Epic[];
  /** Antal ärenden per epic-id */
  counts: Record<string, number>;
  canEdit: boolean;
}) {
  const tr = useT();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });

  return (
    <section>

      {error && (
        <Notice tone="error" className="mt-3">{error}</Notice>
      )}

      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {epics.length === 0 && <li className="px-5 py-4 text-sm text-muted">{tr("Inga epics än.")}</li>}
        {epics.map((epic) => (
          <EpicRow
            key={`${epic.id}-${epic.name}-${epic.color}`}
            epic={epic}
            count={counts[epic.id] ?? 0}
            canEdit={canEdit}
            onSave={(change) => run(() => updateEpic(epic.id, change))}
            onDelete={() => run(() => deleteEpic(epic.id))}
          />
        ))}
        <NewEpicRow onCreate={(name, color) => run(() => createEpic(projectId, name, color))} />
      </ul>
      {!canEdit && <p className="mt-2 text-xs text-muted">{tr("Bara projektets medlemmar och admin kan ändra eller ta bort epics.")}</p>}
    </section>
  );
}

function EpicRow({
  epic,
  count,
  canEdit,
  onSave,
  onDelete,
}: {
  epic: Epic;
  count: number;
  canEdit: boolean;
  onSave: (change: { name?: string; color?: EpicColor }) => void;
  onDelete: () => void;
}) {
  const tr = useT();
  const [name, setName] = useState(epic.name);
  const [confirming, setConfirming] = useState(false);

  const saveName = () => {
    const clean = name.trim();
    if (!clean) return setName(epic.name);
    if (clean !== epic.name) onSave({ name: clean });
  };

  return (
    <li className="flex items-center gap-3 px-5 py-2.5">
      <ColorButton value={epic.color} disabled={!canEdit} onChange={(color) => onSave({ color })} />

      {canEdit ? (
        <input
          value={name}
          aria-label={tr("Namn på epic {name}", { name: epic.name })}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setName(epic.name);
              e.currentTarget.blur();
            }
          }}
          className="min-w-0 flex-1 rounded-md border border-transparent px-1.5 py-1 text-sm hover:border-line focus:border-primary focus:outline-none"
        />
      ) : (
        <span className="min-w-0 flex-1 truncate px-1.5 py-1 text-sm">{epic.name}</span>
      )}

      <span className="shrink-0 text-xs text-muted">
        {count === 1 ? tr("1 ärende") : tr("{n} ärenden", { n: count })}
      </span>

      {canEdit &&
        (confirming ? (
          <span className="flex shrink-0 items-center gap-1 text-xs">
            <span className="text-ink-2">{count > 0 ? tr("Ta bort? Ärendena blir utan epic.") : tr("Ta bort?")}</span>
            <button type="button" onClick={onDelete} className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle">
              {tr("Ta bort")}
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-md px-2 py-1 text-muted hover:bg-subtle hover:text-ink">
              {tr("Avbryt")}
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={tr("Ta bort epic {name}", { name: epic.name })}
            className="shrink-0 rounded-md p-1.5 text-muted hover:bg-subtle hover:text-alert"
          >
            <Trash2 size={15} />
          </button>
        ))}
    </li>
  );
}

/** Färgprick som öppnar färgproverna. */
function ColorButton({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (color: EpicColor) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        aria-label={tr("Byt färg")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="grid size-7 place-items-center rounded-md enabled:hover:bg-subtle"
      >
        <span className={`size-3.5 rounded-full ${epicColor(value).dot}`} />
      </button>
      {open && (
        <div className="absolute left-0 z-20 mt-1 w-max rounded-lg border border-line bg-surface p-2.5 shadow-lg">
          <ColorSwatches
            value={value}
            onChange={(color) => {
              setOpen(false);
              if (color !== value) onChange(color);
            }}
          />
        </div>
      )}
    </div>
  );
}

function NewEpicRow({ onCreate }: { onCreate: (name: string, color: EpicColor) => void }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<EpicColor>(DEFAULT_EPIC_COLOR);

  if (!open) {
    return (
      <li>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-1.5 rounded-b-xl px-5 py-3 text-left text-sm text-muted hover:bg-subtle hover:text-ink"
        >
          <Plus size={15} />
          {tr("Ny epic")}
        </button>
      </li>
    );
  }

  return (
    <li className="px-5 py-3">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onCreate(name.trim(), color);
          setName("");
          setColor(DEFAULT_EPIC_COLOR);
          setOpen(false);
        }}
      >
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          placeholder={tr("Namn på epic")}
          aria-label={tr("Namn på ny epic")}
          className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ColorSwatches value={color} onChange={setColor} />
          <div className="flex items-center gap-2">
            {name.trim() && (
              <span className="text-xs">
                <EpicChip name={name.trim()} color={color} />
              </span>
            )}
            <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
              {tr("Avbryt")}
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {tr("Skapa")}
            </button>
          </div>
        </div>
      </form>
    </li>
  );
}
