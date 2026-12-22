"use client";

import { useRef, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { createSupportTicket } from "@/lib/actions/support";
import { PRIORITY_HINT, SUPPORT_TYPES, shortDuration } from "@/lib/support";
import type { Priority, SupportType } from "@/lib/types";
import { PRIORITY_LABEL, PriorityIcon } from "./TaskBits";
import { useT } from "./LocaleProvider";
import { safeAction } from "@/lib/safeAction";

const PRIORITIES: Priority[] = ["high", "medium", "low"];

/**
 * Nytt supportärende – bara kunder skickar in ärenden. Kunden väljer först vad det gäller
 * (som i Jiras kundportal), skriver rubrik och beskrivning och sätter prioritet – och ser
 * direkt vilken svarstid som gäller.
 */
export function SupportForm({
  projectId,
  slaHours,
  onClose,
  onCreated,
}: {
  /** Kundens projekt (kunden tillhör alltid exakt ett) */
  projectId: string;
  slaHours: Record<Priority, number>;
  onClose: () => void;
  onCreated?: (id: string) => void;
}) {
  const tr = useT();
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [type, setType] = useState<SupportType | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; key: string | null } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!type) return setError(tr("Välj vad ärendet gäller."));
    setPending(true);
    setError(null);
    const res = await safeAction(createSupportTicket({ projectId, type, title, description, priority, url }));
    setPending(false);
    if (res.error || !res.id) return setError(res.error ?? tr("Ärendet kunde inte skickas. Försök igen."));
    setDone({ id: res.id, key: res.key ?? null });
    onCreated?.(res.id);
  }

  const close = () => dialog.current?.close();
  const target = shortDuration(slaHours[priority] * 3600_000);

  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !el.open) el.showModal();
      }}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && close()}
      aria-labelledby="support-form-title"
      className="m-auto max-h-[92dvh] w-full max-w-2xl overflow-y-auto lg:max-w-4xl rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:scrim-dim"
    >
      <div className="flex items-start justify-between gap-4 px-7 pt-6">
        <div>
          <h2 id="support-form-title" className="font-display text-xl font-medium tracking-tight">
            {done ? tr("Tack – vi har tagit emot ärendet") : tr("Hur kan vi hjälpa till?")}
          </h2>
        </div>
        <button type="button" onClick={close} aria-label={tr("Stäng")} className="-mr-2 rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </div>

      {done ? (
        <div className="px-7 pb-7 pt-5">
          <div className="flex items-start gap-3 rounded-lg bg-sla-ok-bg p-4 text-sla-ok-fg">
            <CheckCircle2 size={20} className="mt-0.5 shrink-0" aria-hidden />
            <p className="text-sm leading-relaxed">
              {done.key && <span className="font-medium">{done.key} · </span>}
              {tr("Du får ett mejl nu som bekräftelse, ett när vi har börjat och ett när ärendet är löst. Vi börjar på det inom {time}.", { time: target })}
            </p>
          </div>
          <p className="mt-4 text-sm text-ink-2">{tr("Har du skärmdumpar? Lägg till dem som en kommentar på ärendet.")}</p>
          <div className="mt-6 flex justify-end">
            <button type="button" onClick={close} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover">
              {tr("Klart")}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-7 px-7 pb-7 pt-6">
          {/* På dator: vad det gäller till vänster, resten till höger – så rutan inte blir så hög */}
          <div className="space-y-7 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-8 lg:space-y-0">
          <fieldset>
            <legend className="mb-2.5 text-sm font-medium">{tr("Vad gäller det?")}</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {SUPPORT_TYPES.map((t) => {
                const Icon = t.icon;
                const on = type === t.key;
                return (
                  <label
                    key={t.key}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus ${
                      on ? "border-primary bg-primary-soft" : "border-line hover:border-line-strong hover:bg-subtle"
                    }`}
                  >
                    <input type="radio" name="support-type" value={t.key} checked={on} onChange={() => setType(t.key)} className="sr-only" />
                    <Icon size={18} className={`mt-0.5 shrink-0 ${on ? "text-primary" : "text-muted"}`} aria-hidden />
                    <span>
                      <span className="block text-sm font-medium">{tr(t.ask)}</span>
                      <span className="block text-xs text-muted">{tr(t.hint)}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="space-y-6">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">{tr("Rubrik")}</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
              placeholder={tr("t.ex. Kassan visar fel summa")}
              className="h-10 w-full rounded-md border border-line bg-surface px-3 text-sm outline-none placeholder:text-muted focus:border-primary"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">{tr("Beskrivning")}</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              rows={5}
              maxLength={10000}
              placeholder={tr("Vad hände, vad förväntade du dig, och hur kan vi se felet själva?")}
              className="w-full resize-y rounded-md border border-line bg-surface px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-muted focus:border-primary"
            />
          </label>

          <fieldset>
            <legend className="mb-2.5 text-sm font-medium">{tr("Prioritet")}</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {PRIORITIES.map((p) => {
                const on = priority === p;
                return (
                  <label
                    key={p}
                    className={`flex cursor-pointer flex-col gap-1 rounded-lg border px-3.5 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus ${
                      on ? "border-primary bg-primary-soft" : "border-line hover:border-line-strong hover:bg-subtle"
                    }`}
                  >
                    <input type="radio" name="support-priority" value={p} checked={on} onChange={() => setPriority(p)} className="sr-only" />
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                      <PriorityIcon priority={p} />
                      {tr(PRIORITY_LABEL[p])}
                    </span>
                    <span className="text-xs text-muted">{tr(PRIORITY_HINT[p])}</span>
                    <span className="text-xs text-ink-2">{tr("Påbörjas inom {time}", { time: shortDuration(slaHours[p] * 3600_000) })}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">
              {tr("Länk till sidan")} <span className="font-normal text-muted">{tr("(valfritt)")}</span>
            </span>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              className="h-10 w-full rounded-md border border-line bg-surface px-3 text-sm outline-none placeholder:text-muted focus:border-primary"
            />
          </label>
          </div>
          </div>

          {error && (
            <p role="alert" className="text-sm text-sla-late-fg">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={close} className="rounded-md px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
              {tr("Avbryt")}
            </button>
            <button
              type="submit"
              disabled={pending}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:bg-disabled disabled:text-disabled-ink"
            >
              {pending ? tr("Skickar…") : tr("Skicka ärendet")}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
