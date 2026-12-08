"use client";

import { useRef, useState } from "react";
import { X } from "lucide-react";
import { useT } from "@/components/LocaleProvider";

const BTN = "inline-flex items-center gap-1.5 rounded-md border border-line px-3.5 py-2 text-sm text-ink-2 hover:bg-subtle";
const BTN_PRIMARY = "inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";

function Shell({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode }) {
  const tr = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !el.open) {
          el.showModal();
          el.querySelector("textarea")?.focus();
        }
      }}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      aria-labelledby="absence-dialog-title"
      className="m-auto w-full max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-scrim/20"
    >
      <div className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="absence-dialog-title" className="text-lg font-medium">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-ink-2">{subtitle}</p>}
          </div>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={tr("Stäng")} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Admin nekar en ledighetsansökan och skriver varför. */
export function DenyDialog({ subtitle, onSubmit, onClose }: { subtitle: string; onSubmit: (reason: string) => Promise<string | null>; onClose: () => void }) {
  const tr = useT();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Shell title={tr("Neka ledighet")} subtitle={subtitle} onClose={onClose}>
      <form
        className="mt-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!reason.trim()) return setError(tr("Skriv varför det inte är möjligt."));
          setPending(true);
          const err = await onSubmit(reason.trim());
          setPending(false);
          if (err) setError(err);
          else onClose();
        }}
      >
        <label className="block text-sm font-medium" htmlFor="deny-reason">{tr("Varför är det inte möjligt?")}</label>
        <textarea
          id="deny-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          maxLength={500}
          placeholder={tr("T.ex. två andra är redan lediga då")}
          className="mt-1.5 w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary"
        />
        {error && <p role="alert" className="mt-2 text-sm text-alert">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={BTN}>{tr("Avbryt")}</button>
          <button type="submit" disabled={pending} className={BTN_PRIMARY}>{tr("Neka och skicka")}</button>
        </div>
      </form>
    </Shell>
  );
}

/** Den som ansökt läser varför ledigheten nekades. */
export function ReasonDialog({ title, subtitle, reason, onClose }: { title: string; subtitle: string; reason: string | null; onClose: () => void }) {
  const tr = useT();
  return (
    <Shell title={title} subtitle={subtitle} onClose={onClose}>
      <p className="mt-5 whitespace-pre-wrap rounded-lg bg-subtle px-4 py-3 text-sm">{reason?.trim() || tr("Ingen anledning angavs.")}</p>
      <div className="mt-5 flex justify-end">
        <button type="button" onClick={onClose} className={BTN}>{tr("Stäng")}</button>
      </div>
    </Shell>
  );
}
