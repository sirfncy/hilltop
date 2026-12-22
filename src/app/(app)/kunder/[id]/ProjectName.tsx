"use client";

import { useT } from "@/components/LocaleProvider";
import { useState, useTransition } from "react";
import { Pencil } from "lucide-react";
import { renameProject } from "../actions";
import { Notice } from "@/components/Notice";
import { safeAction } from "@/lib/safeAction";

/** Projektnamnet som rubrik. Admin och projektledare kan klicka och byta namn. */
export function ProjectName({ projectId, name, canEdit }: { projectId: string; name: string; canEdit: boolean }) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(name);
  const [shown, setShown] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const heading = "font-display text-[28px] font-medium leading-tight tracking-tight";

  if (!canEdit) return <h1 className={heading}>{name}</h1>;

  const save = () => {
    setEditing(false);
    const clean = text.trim();
    if (!clean || clean === shown) return setText(shown);
    const before = shown;
    setShown(clean);
    startTransition(async () => {
      const res = await safeAction(renameProject(projectId, clean));
      if (res.error) {
        setShown(before);
        setText(before);
        setError(res.error);
      } else {
        setError(null);
      }
    });
  };

  return (
    <div>
      {editing ? (
        <input
          autoFocus
          value={text}
          aria-label={tr("Projektnamn")}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setText(shown);
              setEditing(false);
            }
          }}
          className={`-mx-2 w-[min(36rem,100%)] rounded-md border border-primary bg-surface px-2 outline-none ${heading}`}
        />
      ) : (
        <h1 className={heading}>
          <button
            type="button"
            onClick={() => setEditing(true)}
            title={tr("Byt namn")}
            className="group -mx-2 inline-flex items-center gap-2 rounded-md px-2 text-left hover:bg-subtle"
          >
            {shown}
            <Pencil size={16} className="hidden text-muted group-hover:block group-focus-visible:block" />
            <span className="sr-only">{tr("– byt namn")}</span>
          </button>
        </h1>
      )}
      {error && (
        <Notice tone="error" className="mt-1">{error}</Notice>
      )}
    </div>
  );
}
