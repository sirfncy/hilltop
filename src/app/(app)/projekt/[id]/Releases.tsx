"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronRight, Copy, Loader2, Plus, Rocket, Search, Sparkles, Trash2, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import { createRelease, deleteRelease, markReleased, setTaskRelease, suggestReleaseNotes, updateRelease } from "@/lib/actions/releases";
import type { Release, ReleaseStatus, ReleaseTaskOption } from "@/lib/data/releases";

type Run = (action: () => Promise<{ error?: string }>) => void;

const MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

/** "2026-12-24" → "24 dec 2026" (utan tidszonsstrul). */
function formatDate(date: string | null) {
  if (!date) return null;
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

const STATUS: Record<ReleaseStatus, { label: string; className: string }> = {
  unreleased: { label: "Ej släppt", className: "bg-subtle text-ink-2" },
  released: { label: "Släppt", className: "bg-leaf-100 text-leaf-900" },
  archived: { label: "Arkiverad", className: "bg-subtle text-muted" },
};

const TASK_STATUS: Record<ReleaseTaskOption["status"], string> = {
  inbox: "Inkorg",
  todo: "Att göra",
  in_progress: "Pågår",
  done: "Klar",
};

/** Release notes i markdown: namn, datum, anteckningar och klara ärenden. */
function releaseMarkdown(release: Release) {
  const date = formatDate(release.released_at ?? release.release_date);
  const done = release.tasks.filter((t) => t.status === "done");
  return [
    `## ${release.name}${date ? ` – ${date}` : ""}`,
    release.notes?.trim() ?? "",
    done.length ? done.map((t) => `- ${t.key ? `${t.key} ` : ""}${t.title}`).join("\n") : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Projektets releaser (som i Jira): se hur långt varje release kommit, lägg till ärenden,
 * skriv release notes och markera som släppt.
 */
export function Releases({
  projectId,
  releases,
  tasks,
  activeSprintTaskIds = [],
  claudeEnabled = false,
}: {
  projectId: string;
  releases: Release[];
  /** Projektets ärenden (utan deluppgifter) – från getReleaseTasks */
  tasks: ReleaseTaskOption[];
  /** Ärenden i pågående sprint – föreslås först när en release skapas */
  activeSprintTaskIds?: string[];
  /** Visa Claude-knappen för kommentaren */
  claudeEnabled?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [pending, startTransition] = useTransition();

  const run: Run = (action) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });

  const free = tasks.filter((t) => !t.release_id);

  return (
    <section>
      {error && (
        <p role="alert" className="mb-3 rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm text-ink">
          {error}
        </p>
      )}

      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {releases.length === 0 && <li className="px-5 py-4 text-sm text-muted">Inga releaser än.</li>}
        {releases.map((release) => (
          <ReleaseRow
            key={release.id}
            release={release}
            free={free}
            expanded={open === release.id}
            onToggle={() => setOpen((o) => (o === release.id ? null : release.id))}
            run={run}
          />
        ))}
        <li>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex w-full items-center gap-1.5 rounded-b-xl px-5 py-3 text-left text-sm text-muted hover:bg-subtle hover:text-ink"
          >
            <Plus size={15} />
            Ny release
          </button>
        </li>
      </ul>
      {creating && (
        <NewReleasePanel
          projectId={projectId}
          tasks={free}
          activeSprintTaskIds={activeSprintTaskIds}
          claudeEnabled={claudeEnabled}
          onClose={() => setCreating(false)}
        />
      )}
    </section>
  );
}

function ReleaseRow({
  release,
  free,
  expanded,
  onToggle,
  run,
}: {
  release: Release;
  free: ReleaseTaskOption[];
  expanded: boolean;
  onToggle: () => void;
  run: Run;
}) {
  const status = STATUS[release.status];
  const date = formatDate(release.status === "released" ? (release.released_at ?? release.release_date) : release.release_date);
  const share = release.total ? release.done / release.total : 0;

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={`flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-subtle ${expanded ? "bg-subtle" : ""}`}
      >
        <ChevronRight size={15} className={`shrink-0 text-muted transition-transform ${expanded ? "rotate-90" : ""}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{release.name}</span>
          {release.description && <span className="block truncate text-xs text-muted">{release.description}</span>}
        </span>
        <span className="hidden w-24 shrink-0 text-xs text-muted sm:block">{date ?? "Inget datum"}</span>
        <span className="flex w-32 shrink-0 flex-col gap-1">
          <span className="text-xs text-ink-2">
            {release.done}/{release.total} klara
          </span>
          <span className="h-1 overflow-hidden rounded-full bg-line" aria-hidden>
            <span className="block h-full rounded-full bg-leaf-700" style={{ width: `${share * 100}%` }} />
          </span>
        </span>
        <span className={`w-20 shrink-0 rounded px-1.5 py-0.5 text-center text-[11px] font-medium ${status.className}`}>{status.label}</span>
      </button>

      {expanded && <ReleaseDetails key={`${release.id}-${release.notes ?? ""}`} release={release} free={free} run={run} />}
    </li>
  );
}

function ReleaseDetails({ release, free, run }: { release: Release; free: ReleaseTaskOption[]; run: Run }) {
  const [notes, setNotes] = useState(release.notes ?? "");
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const released = release.status !== "unreleased";

  const saveNotes = () => {
    if (notes.trim() === (release.notes ?? "").trim()) return;
    run(() => updateRelease(release.id, { notes }));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(releaseMarkdown({ ...release, notes }));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      run(async () => ({ error: "Kunde inte kopiera. Försök igen." }));
    }
  };

  return (
    <div className="space-y-5 border-t border-line px-5 pb-5 pt-4 pl-12">
      <div>
        <label htmlFor={`notes-${release.id}`} className="text-xs font-medium text-ink-2">
          Release notes
        </label>
        <textarea
          id={`notes-${release.id}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={saveNotes}
          rows={4}
          placeholder="Vad är nytt i den här releasen? Sparas automatiskt."
          className="mt-1 w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </div>

      <div>
        <p className="text-xs font-medium text-ink-2">Ärenden</p>
        {release.tasks.length === 0 ? (
          <p className="mt-1 text-sm text-muted">Inga ärenden i releasen än.</p>
        ) : (
          <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
            {release.tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                {t.key && <span className="shrink-0 rounded bg-leaf-100 px-1.5 py-0.5 text-[11px] font-medium text-leaf-900">{t.key}</span>}
                <span className={`min-w-0 flex-1 truncate ${t.status === "done" ? "text-muted line-through" : ""}`}>{t.title}</span>
                <span className="shrink-0 text-xs text-muted">{TASK_STATUS[t.status]}</span>
                <button
                  type="button"
                  onClick={() => run(() => setTaskRelease(t.id, null))}
                  aria-label={`Ta bort ${t.key ?? t.title} från releasen`}
                  className="shrink-0 rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 text-sm">
          <SearchSelect
            label="Lägg till ärende i releasen"
            placeholder={free.length ? "Lägg till ärende…" : "Alla ärenden ligger redan i en release"}
            disabled={free.length === 0}
            options={free.map((t) => ({ value: t.id, label: t.title, hint: t.key ?? undefined }))}
            value=""
            onChange={(taskId) => taskId && run(() => setTaskRelease(taskId, release.id))}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!released ? (
          <button
            type="button"
            onClick={() => run(() => markReleased(release.id))}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover"
          >
            <Rocket size={15} />
            Markera som släppt
          </button>
        ) : (
          <button
            type="button"
            onClick={() => run(() => updateRelease(release.id, { status: "unreleased" }))}
            className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
          >
            Ångra släpp
          </button>
        )}
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
        >
          {copied ? <Check size={15} className="text-primary" /> : <Copy size={15} />}
          {copied ? "Kopierat" : "Kopiera release notes"}
        </button>

        <span className="ml-auto">
          {confirming ? (
            <span className="flex items-center gap-1 text-xs">
              <span className="text-ink-2">{release.total > 0 ? "Ta bort? Ärendena blir utan release." : "Ta bort?"}</span>
              <button
                type="button"
                onClick={() => run(() => deleteRelease(release.id))}
                className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle"
              >
                Ta bort
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="rounded-md px-2 py-1 text-muted hover:bg-subtle hover:text-ink">
                Avbryt
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              aria-label={`Ta bort release ${release.name}`}
              className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-alert"
            >
              <Trash2 size={15} />
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

/** Sidopanel: namn, datum, vilka ärenden som ingår och en kommentar (som Claude kan föreslå). */
function NewReleasePanel({
  projectId,
  tasks,
  activeSprintTaskIds,
  claudeEnabled,
  onClose,
}: {
  projectId: string;
  /** Ärenden som inte redan ligger i en release */
  tasks: ReleaseTaskOption[];
  activeSprintTaskIds: string[];
  claudeEnabled: boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [drafting, startDrafting] = useTransition();
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const inSprint = new Set(activeSprintTaskIds);
  const q = query.trim().toLowerCase();
  const match = (t: ReleaseTaskOption) => !q || `${t.key ?? ""} ${t.title}`.toLowerCase().includes(q);
  const groups = [
    { key: "sprint", label: "Aktiv sprint", items: tasks.filter((t) => inSprint.has(t.id)) },
    { key: "done", label: "Klara", items: tasks.filter((t) => !inSprint.has(t.id) && t.status === "done") },
    { key: "other", label: "Övriga ärenden", items: tasks.filter((t) => !inSprint.has(t.id) && t.status !== "done") },
  ]
    .map((g) => ({ ...g, items: g.items.filter(match) }))
    .filter((g) => g.items.length > 0 && (g.key !== "other" || showAll || q));
  const otherCount = tasks.filter((t) => !inSprint.has(t.id) && t.status !== "done").length;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = () =>
    startSaving(async () => {
      if (!name.trim()) return setError("Ge releasen ett namn.");
      const res = await createRelease(projectId, { name, release_date: date || null, notes, taskIds: [...picked] });
      if (res.error) return setError(res.error);
      onClose();
    });

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Ny release"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[520px] flex-col border-l border-line bg-surface shadow-2xl"
      >
        <header className="flex items-center gap-2 border-b border-line px-6 py-3">
          <Rocket size={16} className="text-muted" />
          <h2 className="font-medium">Ny release</h2>
          <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
          <div className="flex gap-3">
            <label className="min-w-0 flex-1">
              <span className="block text-xs text-ink-2">Namn</span>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="t.ex. 1.2"
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </label>
            <label>
              <span className="block text-xs text-ink-2">Releasedatum</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 rounded-lg border border-line px-3 py-2 text-sm text-ink-2 outline-none focus:border-primary"
              />
            </label>
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-ink-2">Ärenden som ingår</span>
              <span className="text-xs text-muted">{picked.size} valda</span>
            </div>
            <label className="relative mt-1 block">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Sök ärende…"
                aria-label="Sök ärende att lägga i releasen"
                className="w-full rounded-lg border border-line py-1.5 pl-8 pr-3 text-sm outline-none focus:border-primary"
              />
            </label>
            {tasks.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Alla ärenden ligger redan i en release.</p>
            ) : (
              <div className="mt-2 space-y-3">
                {groups.map((g) => {
                  const allOn = g.items.every((t) => picked.has(t.id));
                  return (
                    <div key={g.key}>
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[11px] font-medium uppercase tracking-wider text-muted">{g.label}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPicked((prev) => {
                              const next = new Set(prev);
                              g.items.forEach((t) => (allOn ? next.delete(t.id) : next.add(t.id)));
                              return next;
                            })
                          }
                          className="rounded px-1.5 py-0.5 text-xs text-muted hover:bg-subtle hover:text-ink"
                        >
                          {allOn ? "Avmarkera alla" : "Välj alla"}
                        </button>
                      </div>
                      <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
                        {g.items.map((t) => (
                          <li key={t.id}>
                            <label className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-subtle">
                              <input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)} className="accent-primary" />
                              {t.key && <span className="w-14 shrink-0 text-xs text-muted">{t.key}</span>}
                              <span className="min-w-0 flex-1 truncate">{t.title}</span>
                              <span className="shrink-0 text-xs text-muted">{TASK_STATUS[t.status]}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
                {!showAll && !q && otherCount > 0 && (
                  <button type="button" onClick={() => setShowAll(true)} className="px-1 text-xs text-muted hover:text-ink hover:underline">
                    Visa övriga ärenden ({otherCount})
                  </button>
                )}
                {groups.length === 0 && (q || showAll) && <p className="px-1 text-sm text-muted">Inga ärenden matchar.</p>}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="release-notes" className="text-xs text-ink-2">
                Kommentar
              </label>
              {claudeEnabled && (
                <button
                  type="button"
                  disabled={drafting}
                  onClick={() =>
                    startDrafting(async () => {
                      const res = await suggestReleaseNotes(name, [...picked]);
                      if (res.error) return setError(res.error);
                      setError(null);
                      setNotes(res.text ?? "");
                    })
                  }
                  title="Låt Claude skriva ett förslag utifrån valda ärenden"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-primary hover:bg-primary-soft disabled:opacity-60"
                >
                  {drafting ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  {drafting ? "Claude skriver…" : "Låt Claude skriva"}
                </button>
              )}
            </div>
            <textarea
              id="release-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={6}
              placeholder="Vad är nytt i den här releasen?"
              className="mt-1 w-full resize-y rounded-lg border border-line px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-primary"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-line px-6 py-3">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            Avbryt
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || !name.trim()}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {saving ? "Skapar…" : "Skapa release"}
          </button>
        </footer>
      </aside>
    </>
  );
}
