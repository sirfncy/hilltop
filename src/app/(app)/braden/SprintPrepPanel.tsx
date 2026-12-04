"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { ChevronDown, Layers, X } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { Notice } from "@/components/Notice";
import { TaskSearch, matchesSearch } from "@/components/PersonFilter";
import { formatHours } from "@/lib/format";
import { getSprintPrep, saveSprintPrep, type PrepData } from "@/lib/actions/sprintPrep";
import type { BoardCard, Person, Sprint } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Förbereder nästa sprint i en sidopanel: välj en förplanerad grupp, en epic eller enskilda ärenden
 * från backloggen. Överst syns timmar per person (inklusive det som redan ligger på brädet) – den
 * delen går att fälla ihop. "Klar" fyller brädet; sprinten startas sedan när man vill.
 */
export function SprintPrepPanel({
  projectId,
  people,
  activeSprint,
  plannedSprint,
  boardCards,
  sprintCount,
  onClose,
}: {
  projectId: string;
  people: Person[];
  activeSprint: Sprint | null;
  plannedSprint: Sprint | null;
  /** Det som ligger på brädet just nu */
  boardCards: BoardCard[];
  sprintCount: number;
  onClose: () => void;
}) {
  const [data, setData] = useState<PrepData | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [name, setName] = useState(plannedSprint?.name ?? `Sprint ${sprintCount + 1}`);
  const [endsOn, setEndsOn] = useState(plannedSprint?.ends_on ?? "");
  const [query, setQuery] = useState("");
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Den förberedda sprinten som sparas till = den som ligger först
  const targetId = plannedSprint?.id ?? null;

  useEffect(() => {
    // Förslag på slutdatum (två veckor) sätts i webbläsaren
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!plannedSprint?.ends_on) setEndsOn(iso(new Date(Date.now() + 14 * 24 * 3600 * 1000)));
  }, [plannedSprint?.ends_on]);

  useEffect(() => {
    let alive = true;
    getSprintPrep(projectId).then((d) => {
      if (!alive) return;
      setData(d);
      setSelected(new Set(d.backlog.filter((t) => t.sprint_id && t.sprint_id === targetId).map((t) => t.id)));
    });
    return () => {
      alive = false;
    };
  }, [projectId, targetId]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const backlog = useMemo(() => data?.backlog ?? [], [data]);
  const otherPlanned = (data?.planned ?? []).filter((s) => s.id !== targetId);
  const shown = backlog.filter((t) => matchesSearch(t, query));

  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  // Timmar per person: det som ligger kvar på brädet (pågående sprint) + det som valts
  const load = useMemo(() => {
    const hours = new Map<string, number>();
    const add = (id: string | null, h: number) => hours.set(id ?? "none", (hours.get(id ?? "none") ?? 0) + h);
    if (activeSprint) for (const c of boardCards) if (c.status !== "done") add(c.assignee_id, (c.estimate_hours ?? 0) + c.subtasks.hours);
    for (const t of backlog) if (selected.has(t.id)) add(t.assignee_id, t.hours);
    return [...hours.entries()]
      .map(([id, h]) => {
        const p = people.find((x) => x.id === id);
        return { id, name: p ? (p.full_name ?? p.email) : null, src: p?.avatar_url, hours: h };
      })
      .sort((a, b) => b.hours - a.hours);
  }, [activeSprint, boardCards, backlog, selected, people]);
  const total = load.reduce((s, p) => s + p.hours, 0);
  const max = Math.max(1, ...load.map((p) => p.hours));
  const carried = activeSprint ? boardCards.filter((c) => c.status !== "done").length : 0;

  const epics = useMemo(() => {
    const map = new Map<string, { name: string; ids: string[] }>();
    for (const t of backlog) {
      if (!t.epic_id || !t.epic_name) continue;
      const e = map.get(t.epic_id) ?? { name: t.epic_name, ids: [] };
      e.ids.push(t.id);
      map.set(t.epic_id, e);
    }
    return [...map.values()];
  }, [backlog]);

  const done = () =>
    startTransition(async () => {
      const res = await saveSprintPrep(projectId, targetId, name, endsOn || null, [...selected]);
      if (res.error) return setError(res.error);
      onClose();
    });

  return (
    <>
      <div className="fade-in fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="prep-title"
        className="slideover fixed inset-y-0 right-0 z-50 flex w-full max-w-[520px] flex-col border-l border-line bg-surface shadow-2xl"
      >
        <header className="flex items-center border-b border-line px-6 py-3">
          <div>
            <h2 id="prep-title" className="font-display text-lg font-medium">
              Förbered sprint
            </h2>
            <p className="text-xs text-muted">
              {activeSprint ? `${activeSprint.name} pågår – det här blir nästa sprint` : "Välj vad som ska ligga på brädet"}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>

        {/* Timmar per person – går att fälla ihop */}
        <section className="border-b border-line bg-subtle/60 px-6 py-3">
          <button
            type="button"
            aria-expanded={summaryOpen}
            onClick={() => setSummaryOpen((o) => !o)}
            className="flex w-full items-center gap-2 text-left"
          >
            <ChevronDown size={14} className={`text-muted transition-transform ${summaryOpen ? "" : "-rotate-90"}`} aria-hidden />
            <span className="text-sm font-medium">Timmar per person</span>
            <span className="ml-auto text-sm tabular-nums text-ink-2">{formatHours(total)}</span>
          </button>
          {summaryOpen && (
            <div className="mt-2.5">
              {load.length === 0 ? (
                <p className="text-sm text-muted">Inget valt än.</p>
              ) : (
                <ul className="space-y-2">
                  {load.map((p) => (
                    <li key={p.id} className="flex items-center gap-2 text-sm">
                      <Avatar name={p.name} src={p.src} />
                      <span className="w-32 shrink-0 truncate text-ink-2">{p.name ?? "Ej tilldelad"}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${(p.hours / max) * 100}%` }} />
                      </span>
                      <span className="w-14 shrink-0 text-right tabular-nums">{formatHours(p.hours)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {carried > 0 && (
                <p className="mt-2 text-xs text-muted">
                  Inkluderar {carried} {carried === 1 ? "oavslutat ärende" : "oavslutade ärenden"} som ligger kvar på brädet.
                </p>
              )}
            </div>
          )}
        </section>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <label className="block">
              <span className="block text-xs text-ink-2">Namn</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-ink-2">Slutar</span>
              <input
                type="date"
                value={endsOn}
                onChange={(e) => setEndsOn(e.target.value)}
                className="mt-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </label>
          </div>

          {(otherPlanned.length > 0 || epics.length > 0) && (
            <div>
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted">Välj en grupp</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {otherPlanned.map((s) => {
                  const ids = backlog.filter((t) => t.sprint_id === s.id).map((t) => t.id);
                  const all = ids.length > 0 && ids.every((id) => selected.has(id));
                  return (
                    <Chip key={s.id} active={all} onClick={() => toggle(ids, !all)}>
                      {s.name} · {ids.length}
                    </Chip>
                  );
                })}
                {epics.map((e) => {
                  const all = e.ids.every((id) => selected.has(id));
                  return (
                    <Chip key={e.name} active={all} onClick={() => toggle(e.ids, !all)}>
                      <Layers size={12} aria-hidden /> {e.name} · {e.ids.length}
                    </Chip>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-medium uppercase tracking-wider text-muted">Från backloggen</h3>
              {shown.length > 0 && (
                <button
                  type="button"
                  onClick={() => toggle(shown.map((t) => t.id), !shown.every((t) => selected.has(t.id)))}
                  className="ml-auto text-xs text-primary hover:underline"
                >
                  {shown.every((t) => selected.has(t.id)) ? "Avmarkera synliga" : "Markera synliga"}
                </button>
              )}
            </div>
            <div className="mt-2">
              <TaskSearch value={query} onChange={setQuery} />
            </div>
            {!data ? (
              <p className="mt-3 text-sm text-muted">Hämtar backloggen…</p>
            ) : shown.length === 0 ? (
              <p className="mt-3 text-sm text-muted">{backlog.length === 0 ? "Backloggen är tom." : "Inga träffar."}</p>
            ) : (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                {shown.map((t) => {
                  const p = people.find((x) => x.id === t.assignee_id);
                  return (
                    <li key={t.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-subtle">
                        <input
                          type="checkbox"
                          checked={selected.has(t.id)}
                          onChange={(e) => toggle([t.id], e.target.checked)}
                          className="size-4 shrink-0 accent-primary"
                        />
                        {t.key && <span className="shrink-0 text-xs text-muted">{t.key}</span>}
                        <span className="min-w-0 flex-1 truncate">{t.title}</span>
                        {t.hours > 0 && <span className="shrink-0 text-xs tabular-nums text-muted">{formatHours(t.hours)}</span>}
                        <Avatar name={p ? (p.full_name ?? p.email) : null} src={p?.avatar_url} />
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
        </div>

        <footer className="flex items-center gap-2 border-t border-line px-6 py-4">
          <span className="text-sm text-ink-2">
            {selected.size} {selected.size === 1 ? "ärende" : "ärenden"} valda
          </span>
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            Avbryt
          </button>
          <button
            type="button"
            onClick={done}
            disabled={pending}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {pending ? "Sparar…" : "Klar"}
          </button>
        </footer>
      </aside>
    </>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${
        active ? "border-primary bg-primary-soft text-primary" : "border-line text-ink-2 hover:border-line-strong hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
