"use client";

import { useLocale, useT } from "@/components/LocaleProvider";
import type { Locale } from "@/lib/i18n";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Copy, Link2, Loader2, Plus, Rocket, Search, Sparkles, Trash2, X } from "lucide-react";
import { CODE_STATUS_LABEL, CODE_STATUS_TONE } from "@/lib/gitStatus";
import { SearchSelect } from "@/components/SearchSelect";
import { createRelease, deleteRelease, markReleased, setTaskRelease, updateRelease } from "@/lib/actions/releases";
import type { Release, ReleaseStatus, ReleaseTaskOption } from "@/lib/data/releases";
import { Notice } from "@/components/Notice";
import { read } from "@/lib/read";
import { safeAction } from "@/lib/safeAction";

type Run = (action: () => Promise<{ error?: string }>) => void;

const MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-24" → "24 dec 2026" (utan tidszonsstrul). */
function formatDate(date: string | null, locale: Locale) {
  if (!date) return null;
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return `${d} ${(locale === "en" ? MONTHS_EN : MONTHS)[m - 1]} ${y}`;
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
function releaseMarkdown(release: Release, locale: Locale) {
  const date = formatDate(release.released_at ?? release.release_date, locale);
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
  canManage = true,
  claude = false,
  openId,
}: {
  projectId: string;
  /** Releasen som ska vara utfälld direkt (från en direktlänk) */
  openId?: string;
  releases: Release[];
  /** Projektets ärenden (utan deluppgifter) – från getReleaseTasks */
  tasks: ReleaseTaskOption[];
  /** Ärenden i pågående sprint – föreslås först när en release skapas */
  activeSprintTaskIds?: string[];
  /** Kunder kan bara se releaser, inte skapa nya */
  canManage?: boolean;
  /** Claude skriver release notes automatiskt (admininställning) */
  claude?: boolean;
}) {
  const tr = useT();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(openId ?? null);
  // Från en direktlänk: rulla fram till releasen
  useEffect(() => {
    if (openId) document.getElementById(`release-${openId}`)?.scrollIntoView({ block: "start" });
  }, [openId]);
  const [creating, setCreating] = useState(false);
  const [pending, startTransition] = useTransition();

  const run: Run = (action) =>
    startTransition(async () => {
      const res = await safeAction(action());
      setError(res.error ?? null);
    });

  const free = tasks.filter((t) => !t.release_id);

  return (
    <section>
      {error && (
        <Notice tone="error" className="mb-3">{error}</Notice>
      )}

      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {releases.length === 0 && <li className="px-5 py-4 text-sm text-muted">{tr("Inga releaser än.")}</li>}
        {releases.map((release) => (
          <ReleaseRow
            key={release.id}
            release={release}
            free={free}
            expanded={open === release.id}
            onToggle={() => setOpen((o) => (o === release.id ? null : release.id))}
            run={run}
            claude={claude}
          />
        ))}
        {canManage && (
          <li>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex w-full items-center gap-1.5 rounded-b-xl px-5 py-3 text-left text-sm text-muted hover:bg-subtle hover:text-ink"
            >
              <Plus size={15} />
              {tr("Ny release")}
            </button>
          </li>
        )}
      </ul>
      {canManage && creating && (
        <NewReleasePanel
          projectId={projectId}
          tasks={free}
          activeSprintTaskIds={activeSprintTaskIds}
          claude={claude}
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
  claude,
}: {
  release: Release;
  free: ReleaseTaskOption[];
  expanded: boolean;
  onToggle: () => void;
  run: Run;
  claude: boolean;
}) {
  const tr = useT();
  const locale = useLocale();
  const status = STATUS[release.status];
  const date = formatDate(release.status === "released" ? (release.released_at ?? release.release_date) : release.release_date, locale);
  const share = release.total ? release.done / release.total : 0;

  return (
    <li id={`release-${release.id}`} className="scroll-mt-24">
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
        <span className="hidden w-24 shrink-0 text-xs text-muted sm:block">{date ?? tr("Inget datum")}</span>
        <span className="flex w-32 shrink-0 flex-col gap-1">
          <span className="text-xs text-ink-2">
            {tr("{done}/{total} klara", { done: release.done, total: release.total })}
          </span>
          <span className="h-1 overflow-hidden rounded-full bg-line" aria-hidden>
            <span className="bar-grow block h-full rounded-full bg-leaf-700" style={{ width: `${share * 100}%` }} />
          </span>
        </span>
        <span className={`w-20 shrink-0 rounded px-1.5 py-0.5 text-center text-[11px] font-medium ${status.className}`}>{tr(status.label)}</span>
      </button>

      {expanded && <ReleaseDetails key={`${release.id}-${release.notes ?? ""}`} release={release} free={free} run={run} claude={claude} />}
    </li>
  );
}

function ReleaseDetails({ release, free, run, claude }: { release: Release; free: ReleaseTaskOption[]; run: Run; claude: boolean }) {
  const tr = useT();
  const locale = useLocale();
  const router = useRouter();
  const [notes, setNotes] = useState(release.notes ?? "");
  const [writing, startWriting] = useTransition();
  // Claude får skriva om texten när den är tom eller Claudes egen och inte ändrad (inte heller i rutan just nu)
  const claudeMayWrite = claude && notes === (release.notes ?? "") && (!notes.trim() || release.notes_auto);

  /** Lägg till / ta bort ett ärende – och låt sedan Claude skriva om texten i bakgrunden. */
  const changeTasks = (action: () => Promise<{ error?: string }>) =>
    run(async () => {
      const res = await safeAction(action());
      if (!res.error && claudeMayWrite)
        startWriting(async () => {
          const written = await read("refreshReleaseNotes", release.id).catch(() => null);
          if (written) startWriting(() => router.refresh()); // "Claude skriver…" står kvar tills den nya texten syns
        });
      return res;
    });
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const released = release.status !== "unreleased";

  const saveNotes = () => {
    if (notes.trim() === (release.notes ?? "").trim()) return;
    run(() => updateRelease(release.id, { notes }));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(releaseMarkdown({ ...release, notes }, locale));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      run(async () => ({ error: tr("Kunde inte kopiera. Försök igen.") }));
    }
  };

  /** Direktlänk till releasen (kunden loggar in och ser den utfälld). */
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/kunder/${release.project_id}?flik=releaser&release=${release.id}`);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      run(async () => ({ error: tr("Kunde inte kopiera. Försök igen.") }));
    }
  };

  return (
    <div className="space-y-5 border-t border-line px-5 pb-5 pt-4 pl-12">
      <div>
        <label htmlFor={`notes-${release.id}`} className="text-xs font-medium text-ink-2">
          {tr("Release notes")}
        </label>
        {writing ? (
          <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted">
            <Loader2 size={12} className="animate-spin" />
            {tr("Claude skriver…")}
          </span>
        ) : (
          release.notes_auto && notes === (release.notes ?? "") && (
            <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted">
              <Sparkles size={12} />
              {tr("Skriven av Claude")}
            </span>
          )
        )}
        <textarea
          id={`notes-${release.id}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={saveNotes}
          rows={4}
          placeholder={tr("Vad är nytt i den här releasen? Sparas automatiskt.")}
          className="mt-1 w-full resize-y rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </div>

      <div>
        <p className="text-xs font-medium text-ink-2">{tr("Ärenden")}</p>
        {release.tasks.length === 0 ? (
          <p className="mt-1 text-sm text-muted">{tr("Inga ärenden i releasen än.")}</p>
        ) : (
          <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
            {release.tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                {t.key && <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{t.key}</span>}
                <span className={`min-w-0 flex-1 truncate ${t.status === "done" ? "text-muted line-through" : ""}`}>{t.title}</span>
                {t.code && <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${CODE_STATUS_TONE[t.code]}`}>{tr(CODE_STATUS_LABEL[t.code])}</span>}
                <span className="shrink-0 text-xs text-muted">{tr(TASK_STATUS[t.status])}</span>
                <button
                  type="button"
                  onClick={() => changeTasks(() => setTaskRelease(t.id, null))}
                  aria-label={tr("Ta bort {name} från releasen", { name: t.key ?? t.title })}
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
            label={tr("Lägg till ärende i releasen")}
            placeholder={free.length ? tr("Lägg till ärende…") : tr("Alla ärenden ligger redan i en release")}
            disabled={free.length === 0}
            options={free.map((t) => ({ value: t.id, label: t.title, hint: t.key ?? undefined }))}
            value=""
            onChange={(taskId) => taskId && changeTasks(() => setTaskRelease(taskId, release.id))}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!released ? (
          <button
            type="button"
            onClick={() => run(() => markReleased(release.id))}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover"
          >
            <Rocket size={15} />
            {tr("Markera som släppt")}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => run(() => updateRelease(release.id, { status: "unreleased" }))}
            className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
          >
            {tr("Ångra släpp")}
          </button>
        )}
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
        >
          {copied ? <Check size={15} className="text-primary" /> : <Copy size={15} />}
          {copied ? tr("Kopierat") : tr("Kopiera release notes")}
        </button>
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
        >
          {linkCopied ? <Check size={15} className="text-primary" /> : <Link2 size={15} />}
          {linkCopied ? tr("Länken är kopierad") : tr("Kopiera länk")}
        </button>

        <span className="ml-auto">
          <button
            type="button"
            onClick={() => run(() => deleteRelease(release.id))}
            aria-label={tr("Ta bort release {name}", { name: release.name })}
            className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-alert"
          >
            <Trash2 size={15} />
          </button>
        </span>
      </div>
    </div>
  );
}

/** Sidopanel: namn, datum, vilka ärenden som ingår och en kommentar (lämnas den tom skriver Claude den). */
function NewReleasePanel({
  projectId,
  tasks,
  activeSprintTaskIds,
  claude,
  onClose: onCloseProp,
}: {
  projectId: string;
  /** Ärenden som inte redan ligger i en release */
  tasks: ReleaseTaskOption[];
  activeSprintTaskIds: string[];
  claude: boolean;
  onClose: () => void;
}) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [notes, setNotes] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const inSprint = new Set(activeSprintTaskIds);
  const q = query.trim().toLowerCase();
  const match = (t: ReleaseTaskOption) => !q || `${t.key ?? ""} ${t.title}`.toLowerCase().includes(q);
  const groups = [
    { key: "sprint", label: tr("Aktiv sprint"), items: tasks.filter((t) => inSprint.has(t.id)) },
    { key: "done", label: tr("Klara"), items: tasks.filter((t) => !inSprint.has(t.id) && t.status === "done") },
    { key: "other", label: tr("Övriga ärenden"), items: tasks.filter((t) => !inSprint.has(t.id) && t.status !== "done") },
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
      if (!name.trim()) return setError(tr("Ge releasen ett namn."));
      const res = await safeAction(createRelease(projectId, { name, release_date: date || null, notes, taskIds: [...picked] }));
      if (res.error) return setError(res.error);
      onClose();
    });

  return (
    <Slideover onClose={onClose} closing={closing} label={tr("Ny release")} width={520}>
    <header className="flex items-center gap-2 border-b border-line px-6 py-3">
      <Rocket size={16} className="text-muted" />
      <h2 className="font-medium">{tr("Ny release")}</h2>
      <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
        <X size={18} />
      </button>
    </header>

    <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
      <div className="flex gap-3">
        <label className="min-w-0 flex-1">
          <span className="block text-xs text-ink-2">{tr("Namn")}</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tr("t.ex. 1.2")}
            className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
          />
        </label>
        <label>
          <span className="block text-xs text-ink-2">{tr("Releasedatum")}</span>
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
          <span className="text-xs text-ink-2">{tr("Ärenden som ingår")}</span>
          <span className="text-xs text-muted">{tr("{n} valda", { n: picked.size })}</span>
        </div>
        <label className="relative mt-1 block">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Sök ärende…")}
            aria-label={tr("Sök ärende att lägga i releasen")}
            className="w-full rounded-lg border border-line py-1.5 pl-8 pr-3 text-sm outline-none focus:border-primary"
          />
        </label>
        {tasks.length === 0 ? (
          <p className="mt-2 text-sm text-muted">{tr("Alla ärenden ligger redan i en release.")}</p>
        ) : (
          <div className="mt-2 space-y-3">
            {groups.map((g) => {
              const allOn = g.items.every((t) => picked.has(t.id));
              return (
                <div key={g.key}>
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-medium text-muted">{g.label}</span>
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
                      {allOn ? tr("Avmarkera alla") : tr("Välj alla")}
                    </button>
                  </div>
                  <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
                    {g.items.map((t) => (
                      <li key={t.id}>
                        <label className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-subtle">
                          <input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)} className="accent-primary" />
                          {t.key && <span className="w-14 shrink-0 text-xs text-muted">{t.key}</span>}
                          <span className="min-w-0 flex-1 truncate">{t.title}</span>
                          <span className="shrink-0 text-xs text-muted">{tr(TASK_STATUS[t.status])}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {!showAll && !q && otherCount > 0 && (
              <button type="button" onClick={() => setShowAll(true)} className="px-1 text-xs text-muted hover:text-ink hover:underline">
                {tr("Visa övriga ärenden ({n})", { n: otherCount })}
              </button>
            )}
            {groups.length === 0 && (q || showAll) && <p className="px-1 text-sm text-muted">{tr("Inga ärenden matchar.")}</p>}
          </div>
        )}
      </div>

      <div>
        <label htmlFor="release-notes" className="text-xs text-ink-2">
          {tr("Kommentar")}
        </label>
        <textarea
          id="release-notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={6}
          placeholder={claude && picked.size ? tr("Lämna tomt så skriver Claude den utifrån ärendena.") : tr("Vad är nytt i den här releasen?")}
          className="mt-1 w-full resize-y rounded-lg border border-line px-3 py-2 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </div>

      {error && (
        <Notice tone="error">{error}</Notice>
      )}
    </div>

    <footer className="flex justify-end gap-2 border-t border-line px-6 py-3">
      <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
        {tr("Avbryt")}
      </button>
      <button
        aria-busy={saving}
        type="button"
        onClick={save}
        disabled={saving || !name.trim()}
        className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
      >
        {saving ? (claude && picked.size && !notes.trim() ? tr("Claude skriver…") : tr("Skapar…")) : tr("Skapa release")}
      </button>
    </footer>
    </Slideover>
  );
}
