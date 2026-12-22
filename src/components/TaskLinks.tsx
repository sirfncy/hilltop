"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, CheckSquare, FileSpreadsheet, FileText, Link2, ListTree, PenTool as Figma, Plus, Presentation, X } from "lucide-react";
import { addTaskDocument, deleteTaskDocument } from "@/lib/actions/tasks";
import type { TaskDocument } from "@/lib/types";
import { useClickOutside } from "./TaskBits";
import { useT } from "./LocaleProvider";
import { safeAction } from "@/lib/safeAction";

const DOC_ICON = { doc: FileText, sheet: FileSpreadsheet, slides: Presentation, other: Link2 };

export type AddKind = "figma" | "doc" | "subtask" | "checklist" | "link";

/**
 * Plus-knappen i ärendets övre högra hörn: lägg till deluppgift, checklista,
 * länkat ärende, Figma-länk eller Google Docs/Sheets.
 */
export function AddMenu({ figmaUrl, canSubtask, onPick }: { figmaUrl: string | null; canSubtask: boolean; onPick: (kind: AddKind) => void }) {
  const tr = useT();
  const [menu, setMenu] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, menu, () => setMenu(false));
  const pick = (kind: AddKind) => {
    setMenu(false);
    onPick(kind);
  };
  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu}
        aria-label={tr("Lägg till")}
        title={tr("Lägg till")}
        onClick={() => setMenu((m) => !m)}
        className="grid size-7 place-items-center rounded-md border border-line text-muted transition-colors hover:border-line-strong hover:bg-subtle hover:text-ink"
      >
        <Plus size={15} />
      </button>
      {menu && (
        <ul role="menu" aria-label={tr("Lägg till")} className="absolute right-0 z-30 mt-1 w-56 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {canSubtask && <MenuItem icon={<ListTree size={14} />} label={tr("Deluppgift")} onClick={() => pick("subtask")} />}
          <MenuItem icon={<CheckSquare size={14} />} label={tr("Checklista")} onClick={() => pick("checklist")} />
          <MenuItem icon={<Link2 size={14} />} label={tr("Länkat ärende")} onClick={() => pick("link")} />
          <li role="separator" className="my-1 border-t border-line" />
          <MenuItem icon={<Figma size={14} />} label={figmaUrl ? tr("Byt Figma-länk") : tr("Figma-länk")} onClick={() => pick("figma")} />
          <MenuItem icon={<FileText size={14} />} label={tr("Google Docs eller Sheets")} onClick={() => pick("doc")} />
        </ul>
      )}
    </div>
  );
}

/** Länkarna på ett ärende (Figma och Google Docs/Sheets) som rader under titeln. */
export function TaskLinks({
  taskId,
  figmaUrl,
  documents,
  onFigmaChange,
  onDocumentsChange,
  adding,
  onAddingChange,
  readOnly = false,
}: {
  taskId: string;
  figmaUrl: string | null;
  documents: TaskDocument[];
  /** Svarar med felmeddelandet om det inte gick (panelen visar det) */
  onFigmaChange: (url: string | null) => Promise<string | undefined>;
  onDocumentsChange: (docs: TaskDocument[]) => void;
  /** Vilken länk som läggs till just nu (styrs av plus-menyn) */
  adding: "figma" | "doc" | null;
  onAddingChange: (v: null) => void;
  /** Bara visa länkarna (t.ex. kundens vy av ett supportärende) */
  readOnly?: boolean;
}) {
  const tr = useT();
  const [error, setError] = useState<string | null>(null);

  const hasLinks = Boolean(figmaUrl) || documents.length > 0;

  return (
    <div className={hasLinks || adding || error ? "mt-2" : ""}>
      {hasLinks && (
        <ul className="mb-1 space-y-1">
          {figmaUrl && (
            <LinkRow
              icon={<Figma size={15} className="shrink-0" />}
              title={tr("Öppna i Figma")}
              hint={figmaName(figmaUrl)}
              url={figmaUrl}
              onRemove={readOnly ? undefined : async () => setError((await onFigmaChange(null)) ?? null)}
            />
          )}
          {documents.map((d) => {
            const Icon = DOC_ICON[d.kind];
            return (
              <LinkRow
                key={d.id}
                icon={<Icon size={15} className="shrink-0 text-muted" />}
                title={d.title}
                url={d.url}
                onRemove={readOnly ? undefined : async () => {
                  onDocumentsChange(documents.filter((x) => x.id !== d.id));
                  const res = await safeAction(deleteTaskDocument(d.id));
                  if (res.error) {
                    setError(res.error);
                    onDocumentsChange(documents);
                  }
                }}
              />
            );
          })}
        </ul>
      )}

      {adding && !readOnly && (
        <LinkInput
          key={adding}
          kind={adding}
          onCancel={() => {
            setError(null);
            onAddingChange(null);
          }}
          // Fältet står kvar med adressen i tills den är sparad
          onSave={async (url) => {
            setError(null);
            if (adding === "figma") {
              const failed = await onFigmaChange(url);
              if (failed) return setError(failed);
            } else {
              const res = await safeAction(addTaskDocument(taskId, url));
              if (res.error || !res.document) return setError(res.error ?? tr("Länken kunde inte sparas."));
              onDocumentsChange([...documents, res.document]);
            }
            onAddingChange(null);
          }}
        />
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-alert">
          {error}
        </p>
      )}
    </div>
  );
}

function MenuItem({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <li role="none">
      <button type="button" role="menuitem" onClick={onClick} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle">
        <span className="text-muted">{icon}</span>
        {label}
      </button>
    </li>
  );
}

function LinkRow({ icon, title, hint, url, onRemove }: { icon: React.ReactNode; title: string; hint?: string; url: string; onRemove?: () => void }) {
  const tr = useT();
  return (
    <li className="group flex items-center gap-1">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-sm hover:border-line-strong hover:bg-subtle"
      >
        {icon}
        <span className="truncate font-medium">{title}</span>
        {hint && <span className="min-w-0 truncate text-xs text-muted">{hint}</span>}
        <ArrowUpRight size={13} className="ml-auto shrink-0 text-muted" />
      </a>
      {onRemove && (
        <button
          type="button"
          aria-label={tr("Ta bort länken {title}", { title })}
          onClick={onRemove}
          className="rounded p-1 text-muted opacity-0 hover:text-alert focus:opacity-100 group-hover:opacity-100"
        >
          <X size={14} />
        </button>
      )}
    </li>
  );
}

function LinkInput({ kind, onSave, onCancel }: { kind: "figma" | "doc"; onSave: (url: string) => Promise<void>; onCancel: () => void }) {
  const tr = useT();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const cancelled = useRef(false);
  const save = async () => {
    if (cancelled.current || saving) return;
    if (!text.trim()) return onCancel();
    setSaving(true);
    await onSave(text.trim());
    setSaving(false);
  };
  return (
    <input
      autoFocus
      readOnly={saving}
      aria-busy={saving}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.preventDefault(); // panelen runt om ska inte stängas av samma tryck
          e.stopPropagation();
          cancelled.current = true;
          onCancel();
        }
      }}
      placeholder={kind === "figma" ? tr("Klistra in länk från Figma (Dela → Kopiera länk)") : tr("Klistra in länk från Google Docs eller Sheets")}
      aria-label={kind === "figma" ? tr("Figma-länk") : tr("Länk till Google Docs eller Sheets")}
      className="w-full rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
    />
  );
}

function figmaName(url: string) {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    return decodeURIComponent(parts[2] ?? "").replace(/-/g, " ");
  } catch {
    return "";
  }
}
