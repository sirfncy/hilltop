"use client";

import { useRef, useState } from "react";
import { SmilePlus } from "lucide-react";
import { toggleReaction } from "@/lib/actions/tasks";
import { REACTION_EMOJIS, type Reaction } from "@/lib/types";
import { useClickOutside } from "./TaskBits";
import { useT } from "./LocaleProvider";
import { safeAction } from "@/lib/safeAction";

/** Reaktioner under en kommentar: de som finns som små piller, plus en knapp för att lägga till. */
export function Reactions({ comment, onChange, className = "mt-2" }: { comment: { id: string; reactions: Reaction[] }; onChange: (r: Reaction[]) => void; className?: string }) {
  const tr = useT();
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
    const res = await safeAction(toggleReaction(comment.id, emoji, on));
    if (res.error) onChange(before);
  };

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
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
          aria-label={tr("Reagera")}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="grid size-6 place-items-center rounded-full text-muted hover:bg-subtle hover:text-ink"
        >
          <SmilePlus size={14} />
        </button>
        {open && (
          <div role="menu" aria-label={tr("Välj reaktion")} className="absolute bottom-full left-0 z-20 mb-1 flex gap-0.5 rounded-full border border-line bg-surface p-1 shadow-lg">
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
