"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Flag, Play } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { formatHours } from "@/lib/format";
import { closeSprint, startSprint } from "@/lib/actions/sprints";
import type { Sprint } from "@/lib/types";
import { Notice } from "@/components/Notice";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shortDate = (date: string) => new Date(date + "T00:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" });

/**
 * Sprint för valt projekt: visar pågående sprint och låter admin/projektledare
 * starta eller stänga den.
 */
export function SprintControl({
  projectId,
  sprint,
  sprintCount,
  openCount,
  doneCount,
  canManage,
  todayISO,
  load,
}: {
  projectId: string;
  sprint: Sprint | null;
  sprintCount: number;
  /** Oavslutade ärenden på brädet */
  openCount: number;
  /** Klara ärenden på brädet */
  doneCount: number;
  canManage: boolean;
  todayISO: string;
  /** Estimerade timmar per person för oavslutade ärenden (det som hamnar i sprinten) */
  load: { id: string; name: string | null; src?: string | null; hours: number }[];
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [defaultEnd, setDefaultEnd] = useState("");
  const [pending, startTransition] = useTransition();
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

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await action();
      if (res.error) return setError(res.error);
      setError(null);
      setOpen(false);
    });

  if (!sprint && !canManage) return <span className="text-sm text-muted">Ingen pågående sprint</span>;

  return (
    <div ref={root} className="relative flex items-center gap-2">
      {sprint && (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-200 bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary">
          <Flag size={12} aria-hidden />
          {sprint.name}
          {sprint.ends_on && <span className="font-normal opacity-80">· slutar {shortDate(sprint.ends_on)}</span>}
        </span>
      )}
      {sprint?.ends_on && <DaysLeft endsOn={sprint.ends_on} todayISO={todayISO} />}
      {canManage && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setError(null);
            // Förslag: två veckor (sista dagen = om 13 dagar)
            setDefaultEnd(iso(new Date(Date.now() + 13 * 24 * 3600 * 1000)));
            setOpen((o) => !o);
          }}
          className={
            sprint
              ? "rounded-md border border-line bg-surface px-2.5 py-1 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
              : "inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-white hover:bg-primary-hover"
          }
        >
          {sprint ? (
            "Stäng sprint"
          ) : (
            <>
              <Play size={13} aria-hidden />
              Starta sprint
            </>
          )}
        </button>
      )}

      {open && (
        <div className="absolute right-0 top-full z-30 mt-1 w-80 rounded-lg border border-line bg-surface p-4 shadow-lg">
          {sprint ? (
            <>
              <p className="font-medium">Stäng {sprint.name}?</p>
              <ul className="mt-2 space-y-1 text-sm text-ink-2">
                <li>
                  {doneCount} {doneCount === 1 ? "klart ärende" : "klara ärenden"} arkiveras med sprinten och försvinner från brädet.
                </li>
                <li>
                  {openCount} {openCount === 1 ? "oavslutat ärende" : "oavslutade ärenden"} ligger kvar och följer med till nästa sprint.
                </li>
              </ul>
              {error && <Notice tone="error" className="mt-2">{error}</Notice>}
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
                  Avbryt
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => closeSprint(sprint.id))}
                  className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
                >
                  {pending ? "Stänger…" : "Stäng sprint"}
                </button>
              </div>
            </>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                run(() => startSprint(projectId, String(f.get("name") ?? ""), String(f.get("ends_on") ?? "") || null));
              }}
            >
              <p className="font-medium">Starta sprint</p>
              <label className="mt-3 block">
                <span className="block text-xs text-ink-2">Namn</span>
                <input
                  name="name"
                  autoFocus
                  required
                  defaultValue={`Sprint ${sprintCount + 1}`}
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </label>
              <label className="mt-3 block">
                <span className="block text-xs text-ink-2">Slutar</span>
                <input
                  name="ends_on"
                  type="date"
                  defaultValue={defaultEnd}
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
                />
              </label>
              <p className="mt-3 text-sm text-ink-2">
                {openCount} {openCount === 1 ? "oavslutat ärende" : "oavslutade ärenden"} läggs i sprinten (eller de du planerat i{" "}
                <Link href={`/projekt/${projectId}?flik=backlog`} className="text-primary hover:underline">
                  backloggen
                </Link>
                ).
              </p>
              {load.length > 0 && (
                <ul className="mt-3 space-y-1.5 border-t border-line pt-3" aria-label="Timmar per person">
                  {load.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 text-sm">
                      <Avatar name={p.name} src={p.src} />
                      <span className="min-w-0 flex-1 truncate text-ink-2">{p.name ?? "Ej tilldelad"}</span>
                      <span className="tabular-nums">{formatHours(p.hours)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {error && <Notice tone="error" className="mt-2">{error}</Notice>}
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
                  Avbryt
                </button>
                <button
                  type="submit"
                  disabled={pending}
                  className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
                >
                  {pending ? "Startar…" : "Starta sprint"}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/** "5 dagar kvar" / "Sista dagen" / "2 dagar över". */
function DaysLeft({ endsOn, todayISO }: { endsOn: string; todayISO: string }) {
  const days = Math.round((Date.parse(endsOn) - Date.parse(todayISO)) / 86_400_000);
  const text = days > 1 ? `${days} dagar kvar` : days === 1 ? "1 dag kvar" : days === 0 ? "Sista dagen" : `${-days} ${days === -1 ? "dag" : "dagar"} över`;
  return <span className={`text-xs ${days < 0 ? "font-medium text-alert" : days <= 2 ? "text-sun-900" : "text-muted"}`}>{text}</span>;
}
