"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { getCreateOptions } from "@/lib/actions/create";
import { addInboxTodo } from "@/lib/actions/inbox";
import { createProjectTask } from "@/lib/actions/projectExtras";
import { MeetingDialog } from "@/app/(app)/veckoplan/MeetingDialog";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { todayInTz } from "@/lib/timezone";
import { t, type Locale } from "@/lib/i18n";
import type { Person } from "@/lib/types";

type Kind = "quick" | "task" | "meeting";
type Options = { projects: { id: string; name: string; code: string | null }[]; people: Person[] };

const KINDS: { key: Kind; label: string }[] = [
  { key: "quick", label: "Snabbuppgift" },
  { key: "task", label: "Ärende" },
  { key: "meeting", label: "Möte" },
];

/** Plusknappen vid loggan: skapa något snabbt var du än är. Snabbuppgift är förvalt. */
export function CreateMenu({ meId, locale }: { meId: string; locale: Locale }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("quick");
  const [options, setOptions] = useState<Options | null>(null);
  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState("");
  const [another, setAnother] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const tz = useTimeZone();

  const close = () => {
    setOpen(false);
    setKind("quick");
    setTitle("");
    setError(null);
    setSaved(null);
  };

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  // Projekt och personer hämtas först när dialogen öppnas
  useEffect(() => {
    if (!open || options) return;
    let alive = true;
    getCreateOptions().then((o) => alive && setOptions(o));
    return () => {
      alive = false;
    };
  }, [open, options]);

  function submit() {
    const clean = title.trim();
    if (!clean) return setError(t(locale, "Skriv en titel."));
    if (kind === "task" && !projectId) return setError(t(locale, "Välj ett projekt."));
    setError(null);
    startTransition(async () => {
      const res =
        kind === "task"
          ? await createProjectTask(projectId, { title: clean, assignee_id: meId, estimate_hours: null })
          : await addInboxTodo(clean);
      if (res.error) return setError(res.error);
      router.refresh();
      if (another) {
        setTitle("");
        setSaved(clean);
        input.current?.focus();
      } else close();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t(locale, "Skapa")}
        title={t(locale, "Skapa")}
        className="ml-auto rounded-md p-1.5 text-ink-2 hover:bg-nav-active/60 hover:text-ink"
      >
        <Plus size={20} />
      </button>

      {open && kind === "meeting" && (
        <MeetingDialog people={options?.people ?? []} defaultDate={todayInTz(tz)} onClose={close} />
      )}

      {open && kind !== "meeting" && (
        <>
          <div className="fade-in fixed inset-0 z-[60] bg-ink/10" onClick={close} aria-hidden />
          <div role="dialog" aria-modal="true" aria-label={t(locale, "Skapa")} className="dialog fixed left-1/2 top-24 z-[70] w-full max-w-lg -translate-x-1/2 rounded-xl border border-line bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-medium">{t(locale, "Skapa")}</h2>
              <button type="button" onClick={close} aria-label={t(locale, "Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
                <X size={18} />
              </button>
            </div>

            <div role="tablist" aria-label={t(locale, "Vad vill du skapa?")} className="mt-4 inline-flex rounded-lg border border-line bg-subtle p-0.5">
              {KINDS.map((k) => (
                <button
                  key={k.key}
                  type="button"
                  role="tab"
                  aria-selected={kind === k.key}
                  onClick={() => {
                    setKind(k.key);
                    setError(null);
                  }}
                  className={`rounded-md px-3 py-1 text-sm ${kind === k.key ? "bg-surface font-medium text-ink shadow-sm" : "text-ink-2 hover:text-ink"}`}
                >
                  {t(locale, k.label)}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <label className="mt-5 block">
                <span className="block text-xs text-ink-2">{t(locale, "Sammanfattning")}</span>
                <input
                  ref={input}
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={300}
                  placeholder={t(locale, "Vad ska göras?")}
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </label>

              {kind === "task" ? (
                <label className="mt-4 block">
                  <span className="block text-xs text-ink-2">{t(locale, "Projekt")}</span>
                  <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary">
                    <option value="">{t(locale, "Välj projekt")}</option>
                    {options?.projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="mt-3 text-xs text-muted">{t(locale, "Sparas i Mitt arbete. Du kan planera den till ett projekt senare.")}</p>
              )}

              {error && <p role="alert" className="mt-3 text-xs text-alert">{error}</p>}
              {saved && !error && <p role="status" className="mt-3 text-xs text-muted">{t(locale, "Sparat")}: {saved}</p>}

              <div className="mt-6 flex items-center justify-between">
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  <input type="checkbox" checked={another} onChange={(e) => setAnother(e.target.checked)} />
                  {t(locale, "Skapa en annan")}
                </label>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={close} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
                    {t(locale, "Avbryt")}
                  </button>
                  <button type="submit" disabled={pending} className="rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-60">
                    {t(locale, "Skapa")}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </>
      )}
    </>
  );
}
