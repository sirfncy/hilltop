"use client";

import { useRef, useState, useTransition } from "react";
import { X } from "lucide-react";
import { createTaskFromMail } from "@/lib/actions/inbox";
import type { InboxData, InboxItem } from "@/lib/data/inbox";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { zonedToUtc } from "@/lib/timezone";
import { t, type Locale } from "@/lib/i18n";

type Mail = Extract<InboxItem, { kind: "mail" }>;

const field = "mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary";

/**
 * "task": skapa ett ärende i ett projekt (projekt krävs).
 * "plan": lägg mejlet som ett ärende i veckoplanen (projekt är valfritt, dag och tid krävs).
 */
export function MailTaskDialog({
  mail,
  mode,
  data,
  todayISO,
  locale,
  onClose,
  onDone,
}: {
  mail: Mail;
  mode: "task" | "plan";
  data: Pick<InboxData, "projects" | "people" | "me">;
  todayISO: string;
  locale: Locale;
  onClose: () => void;
  onDone: (message: string, href: string) => void;
}) {
  const tz = useTimeZone();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [date, setDate] = useState(todayISO);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("09:30");
  const plan = mode === "plan";

  return (
    <dialog
      ref={(el) => {
        dialog.current = el;
        if (el && !el.open) {
          el.showModal();
          el.querySelector<HTMLInputElement>("input[name=title]")?.select();
        }
      }}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      aria-labelledby="mail-task-title"
      className="m-auto w-full max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-scrim/20"
    >
      <form
        className="p-6"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const projectId = (f.get("project") as string) || null;
          startTransition(async () => {
            const res = await createTaskFromMail({
              messageId: mail.id.replace(/^mail-/, ""),
              title: String(f.get("title") ?? ""),
              projectId,
              assigneeId: plan ? null : (f.get("assignee") as string) || null,
              plan: plan ? { date, start_at: zonedToUtc(date, start, tz), end_at: zonedToUtc(date, end, tz) } : undefined,
            });
            if (res.error) return setError(t(locale, res.error));
            onDone(plan ? t(locale, "Mejlet ligger nu i veckoplanen.") : t(locale, "Ärendet är skapat."), plan ? "/veckoplan" : "/braden");
            dialog.current?.close();
          });
        }}
      >
        <div className="flex items-start justify-between">
          <h2 id="mail-task-title" className="font-display text-lg font-medium">
            {plan ? t(locale, "Lägg mejlet i veckoplanen") : t(locale, "Skapa ärende av mejl")}
          </h2>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={t(locale, "Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>
        <p className="mt-1 truncate text-xs text-muted">{t(locale, "Från")} {mail.from}</p>

        <label className="mt-5 block">
          <span className="block text-xs text-ink-2">{t(locale, "Namn på ärendet")}</span>
          <input name="title" required defaultValue={mail.subject} className={field} />
        </label>

        <label className="mt-4 block">
          <span className="block text-xs text-ink-2">{t(locale, "Projekt")}</span>
          <select name="project" required={!plan} defaultValue="" className={field}>
            <option value="" disabled={!plan}>
              {plan ? t(locale, "Inget projekt") : t(locale, "Välj projekt…")}
            </option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.code} · ` : ""}
                {p.name}
              </option>
            ))}
          </select>
        </label>

        {!plan && (
          <label className="mt-4 block">
            <span className="block text-xs text-ink-2">{t(locale, "Tilldela")}</span>
            <select name="assignee" defaultValue={data.me ?? ""} className={field}>
              <option value="">{t(locale, "Ingen")}</option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name ?? p.email}
                  {p.id === data.me ? ` (${t(locale, "du")})` : ""}
                </option>
              ))}
            </select>
          </label>
        )}

        {plan && (
          <div className="mt-4 grid grid-cols-3 gap-3">
            <label className="block">
              <span className="block text-xs text-ink-2">{t(locale, "Dag")}</span>
              <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={field} />
            </label>
            <label className="block">
              <span className="block text-xs text-ink-2">{t(locale, "Från")}</span>
              <input type="time" required step={900} value={start} onChange={(e) => setStart(e.target.value)} className={field} />
            </label>
            <label className="block">
              <span className="block text-xs text-ink-2">{t(locale, "Till")}</span>
              <input type="time" required step={900} value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
            </label>
          </div>
        )}

        <p className="mt-4 text-xs text-muted">
          {t(locale, "Mejlets text och avsändare sparas i ärendets beskrivning, så att alla kan läsa den.")}
        </p>
        {error && (
          <p role="alert" className="mt-3 text-xs text-alert">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            {t(locale, "Avbryt")}
          </button>
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {pending ? t(locale, "Sparar…") : plan ? t(locale, "Lägg i veckoplanen") : t(locale, "Skapa ärende")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
