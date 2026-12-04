"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, FileSpreadsheet, FileText, Link2, PenTool as Figma, Plus, Presentation, X } from "lucide-react";
import { addTaskDocument, deleteTaskDocument } from "@/lib/actions/tasks";
import type { TaskDocument } from "@/lib/types";
import { useClickOutside } from "./TaskBits";

const DOC_ICON = { doc: FileText, sheet: FileSpreadsheet, slides: Presentation, other: Link2 };

type Adding = null | "figma" | "doc";

/**
 * Länkar på ett ärende: Figma och Google Docs/Sheets. En diskret plus-ikon
 * öppnar en meny för att lägga till; länkarna visas som rader under titeln.
 */
export function TaskLinks({
  taskId,
  figmaUrl,
  documents,
  onFigmaChange,
  onDocumentsChange,
}: {
  taskId: string;
  figmaUrl: string | null;
  documents: TaskDocument[];
  onFigmaChange: (url: string | null) => Promise<void>;
  onDocumentsChange: (docs: TaskDocument[]) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [adding, setAdding] = useState<Adding>(null);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, menu, () => setMenu(false));

  const hasLinks = Boolean(figmaUrl) || documents.length > 0;

  return (
    <div className="mt-2">
      {hasLinks && (
        <ul className="mb-1 space-y-1">
          {figmaUrl && (
            <LinkRow
              icon={<Figma size={15} className="shrink-0" />}
              title="Öppna i Figma"
              hint={figmaName(figmaUrl)}
              url={figmaUrl}
              onRemove={() => onFigmaChange(null)}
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
                onRemove={async () => {
                  onDocumentsChange(documents.filter((x) => x.id !== d.id));
                  const res = await deleteTaskDocument(d.id);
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

      {adding ? (
        <LinkInput
          kind={adding}
          onCancel={() => setAdding(null)}
          onSave={async (url) => {
            setAdding(null);
            setError(null);
            if (adding === "figma") return onFigmaChange(url);
            const res = await addTaskDocument(taskId, url);
            if (res.error || !res.document) return setError(res.error ?? "Länken kunde inte sparas.");
            onDocumentsChange([...documents, res.document]);
          }}
        />
      ) : (
        <div ref={root} className="relative inline-block">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-label="Lägg till länk"
            title="Lägg till länk"
            onClick={() => setMenu((m) => !m)}
            className="grid size-6 place-items-center rounded-md text-muted transition-colors hover:bg-subtle hover:text-ink"
          >
            <Plus size={15} />
          </button>
          {menu && (
            <ul role="menu" aria-label="Lägg till länk" className="absolute left-0 z-30 mt-1 w-56 rounded-lg border border-line bg-surface p-1 shadow-lg">
              <MenuItem
                icon={<Figma size={14} />}
                label={figmaUrl ? "Byt Figma-länk" : "Figma-länk"}
                onClick={() => {
                  setMenu(false);
                  setAdding("figma");
                }}
              />
              <MenuItem
                icon={<FileText size={14} />}
                label="Google Docs eller Sheets"
                onClick={() => {
                  setMenu(false);
                  setAdding("doc");
                }}
              />
            </ul>
          )}
        </div>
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

function LinkRow({ icon, title, hint, url, onRemove }: { icon: React.ReactNode; title: string; hint?: string; url: string; onRemove: () => void }) {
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
      <button
        type="button"
        aria-label={`Ta bort länken ${title}`}
        onClick={onRemove}
        className="rounded p-1 text-muted opacity-0 hover:text-alert focus:opacity-100 group-hover:opacity-100"
      >
        <X size={14} />
      </button>
    </li>
  );
}

function LinkInput({ kind, onSave, onCancel }: { kind: "figma" | "doc"; onSave: (url: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  return (
    <input
      autoFocus
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text.trim() ? onSave(text.trim()) : onCancel())}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.stopPropagation();
          setText("");
          onCancel();
        }
      }}
      placeholder={kind === "figma" ? "Klistra in länk från Figma (Dela → Kopiera länk)" : "Klistra in länk från Google Docs eller Sheets"}
      aria-label={kind === "figma" ? "Figma-länk" : "Länk till Google Docs eller Sheets"}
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
