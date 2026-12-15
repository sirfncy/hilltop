"use client";

import { useEffect, useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { ChevronLeft, ChevronRight, Flag, Plus, Trash2, X } from "lucide-react";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { PageHeader } from "@/components/PageHeader";
import { SearchSelect } from "@/components/SearchSelect";
import { Avatar } from "@/components/AssigneeMenu";
import { addBlock, moveBlock, resizeBlock, saveSprintHours, updateBlock } from "@/lib/actions/allocation";
import { dragSpan, packLanes, spreadHours, weekAt, type AllocationGroup } from "@/lib/allocationGroups";
import type { AllocationItem, AllocationPerson, AllocationView, AllocationWeek } from "@/lib/data/allocation";
import { Notice } from "@/components/Notice";
import { useT } from "@/components/LocaleProvider";

/** 7.25 → "7,3", 8 → "8" */
const num = (h: number) => String(Math.round(h * 10) / 10).replace(".", ",");

type Open = { person: AllocationPerson; week: AllocationWeek; rect: DOMRect };

export function AllocationGrid({ view, isAdmin, canManage = isAdmin }: { view: AllocationView; isAdmin: boolean; /** Admin/projektledare planerar; andra ser bara */ canManage?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState<Open | null>(null);
  const [blocking, setBlocking] = useState<{ personId: string; week: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Mobil: två veckor åt gången
  const mobile = useIsMobile();
  const [mobileStart, setMobileStart] = useState(0);
  const count = mobile ? Math.min(MOBILE_WEEKS, view.weeks.length) : view.weeks.length;
  const offset = mobile ? Math.max(0, Math.min(mobileStart, view.weeks.length - count)) : 0;
  const visible = view.weeks.slice(offset, offset + count);

  const itemsFor = (personId: string, week: string) => view.cells[personId]?.[week] ?? [];

  return (
    <div className="page">
      <PageHeader title={tr("Allokering & Prognosering")} />
      {view.people.length === 0 ? (
        <p className="text-sm text-muted">{isAdmin ? tr("Inga aktiva personer.") : tr("Ingen allokering att visa.")}</p>
      ) : (
        <>
          {mobile && (
            <div className="mb-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMobileStart(Math.max(0, offset - count))}
                disabled={offset === 0}
                aria-label={tr("Föregående veckor")}
                className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-ink-2 hover:bg-subtle disabled:text-disabled-ink"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-sm font-medium text-ink" aria-live="polite">
                {tr("v. {a}–{b}", { a: visible[0].number, b: visible[visible.length - 1].number })}
              </span>
              <button
                type="button"
                onClick={() => setMobileStart(Math.min(view.weeks.length - count, offset + count))}
                disabled={offset + count >= view.weeks.length}
                aria-label={tr("Nästa veckor")}
                className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-ink-2 hover:bg-subtle disabled:text-disabled-ink"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {error && (
            <Notice tone="error" className="mb-3">
              {error}
            </Notice>
          )}
          <div className="overflow-x-auto rounded-xl border border-line bg-surface">
            <table className="w-full table-fixed border-collapse text-sm sm:min-w-[904px]">
              <colgroup>
                <col className="w-[112px] sm:w-[200px]" />
                {visible.map((w) => (
                  <col key={w.start} />
                ))}
              </colgroup>
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="sticky left-0 z-10 bg-surface px-3 py-3 text-left font-normal text-muted sm:px-4">
                    {tr("Person")}
                  </th>
                  {visible.map((w) => (
                    <th key={w.start} scope="col" className="px-1 py-3 text-center font-normal sm:px-2">
                      <div className={w.current ? "font-medium text-primary" : "text-ink-2"}>{tr("v. {n}", { n: w.number })}</div>
                      <div className="text-xs text-muted">{w.label}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              {view.people.map((person) => {
                const groups = view.groups[person.id] ?? [];
                const sprints = sprintRuns(view.weeks.map((w) => itemsFor(person.id, w.start)));
                const shown = [...groups, ...sprints].some((g) => g.last >= offset && g.first < offset + count);
                return (
                  <tbody key={person.id} className="border-b border-line last:border-b-0">
                    <tr>
                      <th scope="row" rowSpan={shown ? 2 : 1} className="sticky left-0 z-10 bg-surface px-3 py-2 text-left align-top font-normal sm:px-4">
                        <div className="flex min-h-12 items-center gap-2.5">
                          {/* Mobil: bara namnet – det ger plats åt veckorna */}
                          <span className="hidden sm:contents">
                            <Avatar name={person.full_name ?? person.email} src={person.avatar_url} size="md" />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-ink">{person.full_name ?? person.email}</div>
                            <div className="text-xs text-muted">{tr("{n} h/v", { n: num(person.capacity) })}</div>
                          </div>
                        </div>
                      </th>
                      {visible.map((w) => {
                        const items = itemsFor(person.id, w.start);
                        const isOpen = open?.person.id === person.id && open.week.start === w.start;
                        return (
                          <td key={w.start} className="p-1">
                            <Cell
                              total={items.reduce((s, i) => s + i.sprint + i.block, 0)}
                              capacity={person.capacity}
                              active={isOpen}
                              label={tr("{name}, vecka {n}", { name: person.full_name ?? tr("Person"), n: w.number })}
                              onClick={(rect) => setOpen(isOpen ? null : { person, week: w, rect })}
                            />
                          </td>
                        );
                      })}
                    </tr>
                    {shown && (
                      <tr>
                        <td colSpan={count} className="px-1 pb-2">
                          <BlockLanes
                            groups={groups}
                            sprints={sprints}
                            hoursAt={(projectId, i) => {
                              // Kundens hela tid den veckan = summan av raderna i veckorutan (estimerat + sprint)
                              const it = itemsFor(person.id, view.weeks[i].start).find((x) => x.projectId === projectId);
                              return it ? it.sprint + it.block : 0;
                            }}
                            sprintAt={(projectId, i) => {
                              const it = itemsFor(person.id, view.weeks[i].start).find((x) => x.projectId === projectId);
                              return it ? sprintPart(it) : 0;
                            }}
                            weeks={view.weeks}
                            offset={offset}
                            count={count}
                            projects={view.projects}
                            canManage={canManage}
                            onError={setError}
                            onOpen={(week, rect) => setOpen({ person, week, rect })}
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                );
              })}
            </table>
          </div>
        </>
      )}

      {open && (
        <CellPopover
          key={`${open.person.id}-${open.week.start}`}
          open={open}
          items={itemsFor(open.person.id, open.week.start)}
          projects={view.projects}
          tasks={view.tasks}
          canManage={canManage}
          onBlock={() => {
            setBlocking({ personId: open.person.id, week: open.week.start });
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}

      {canManage && blocking && <BlockDialog view={view} initial={blocking} onClose={() => setBlocking(null)} />}
    </div>
  );
}

const MOBILE_WEEKS = 2;
const MOBILE_QUERY = "(max-width: 639px)";
const subscribeMobile = (cb: () => void) => {
  const m = window.matchMedia(MOBILE_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
function useIsMobile() {
  return useSyncExternalStore(subscribeMobile, () => window.matchMedia(MOBILE_QUERY).matches, () => false);
}

/** Sprinttid räknas bara som sprint när kunden faktiskt har sprintärenden den veckan */
const sprintPart = (i: AllocationItem) => (i.sprintAuto >= 0.04 ? i.sprint : 0);
/** Allokerad tid: blocken, plus en kvarglömd justering hos en kund utan sprint */
const allocPart = (i: AllocationItem) => i.block + (i.sprintAuto >= 0.04 ? 0 : i.sprint);

/** Sprinttid som stapel: en kunds veckor i följd med bara sprinttid, utan allokering (index bland alla veckor) */
type SprintRun = { key: string; projectId: string; first: number; last: number; hours: number[] };

function sprintRuns(weeks: AllocationItem[][]): SprintRun[] {
  const runs: SprintRun[] = [];
  const projects = new Set(weeks.flatMap((items) => items.map((i) => i.projectId)));
  for (const projectId of projects) {
    let run: SprintRun | null = null;
    weeks.forEach((items, w) => {
      const item = items.find((i) => i.projectId === projectId);
      // Veckor där kunden har en allokering ritas av allokeringens stapel – en stapel per kund och vecka
      const h = item && item.blocks.length === 0 ? sprintPart(item) : 0;
      if (h < 0.04) return void (run = null);
      if (run && run.last === w - 1) {
        run.last = w;
        run.hours.push(h);
      } else {
        run = { key: `sprint-${projectId}-${w}`, projectId, first: w, last: w, hours: [h] };
        runs.push(run);
      }
    });
  }
  return runs;
}

type Span = { first: number; last: number };
/** Höjd per bana: stapel 28 px + 4 px luft */
const LANE = 32;
/** edge "move" = hela blocket dras; `grab` är veckan man tog tag i och `x` var pekaren började */
type Drag = Span & { key: string; edge: "start" | "end" | "move"; pointerId: number; left: number; width: number; moved: boolean; grab: number; x: number };

/**
 * Allokeringsblocken som staplar under personens veckor. Kanterna går att dra (eller flytta med
 * piltangenterna) för att dra ut tiden på fler veckor – eller korta den. Blockets tid fördelas då
 * jämnt på veckorna. Ett klick på stapeln öppnar veckan.
 */
function BlockLanes({
  groups,
  weeks,
  offset,
  count,
  projects,
  canManage,
  onError,
  onOpen,
  hoursAt,
  sprintAt,
  sprints,
}: {
  groups: AllocationGroup[];
  /** Sprinttiden, som egna staplar (räknas fram ur sprintarna – går inte att dra i) */
  sprints: SprintRun[];
  /** Kundens timmar en vecka (index bland alla veckor) – samma som i veckorutan */
  hoursAt: (projectId: string, weekIndex: number) => number;
  /** Hur mycket av kundens tid en vecka som är sprinttid */
  sprintAt: (projectId: string, weekIndex: number) => number;
  weeks: AllocationWeek[];
  offset: number;
  count: number;
  projects: AllocationView["projects"];
  canManage: boolean;
  onError: (error: string | null) => void;
  onOpen: (week: AllocationWeek, rect: DOMRect) => void;
}) {
  const tr = useT();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pending, startTransition] = useTransition();
  // Det nya spannet visas direkt, tills servern skickat tillbaka de nya veckorna
  const [saved, setSaved] = useOptimistic<Record<string, Span>, { key: string; span: Span }>({}, (prev, { key, span }) => ({ ...prev, [key]: span }));
  const lastIndex = weeks.length - 1;
  // Ett block kan inte flyttas till en vecka som redan varit
  const minStart = Math.max(0, weeks.findIndex((w) => w.current));

  // Esc avbryter en pågående dragning
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDrag(null);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [dragging]);

  const spanOf = (g: AllocationGroup): Span => (drag?.key === g.key ? drag : (saved[g.key] ?? g));
  const total = (g: AllocationGroup) => g.hours.reduce((s, h) => s + h, 0);
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? tr("Okänd kund");

  type LaneItem = Span & { projectId: string; g?: AllocationGroup; s?: SprintRun };
  const lanes = packLanes<LaneItem>(
    [
      ...sprints.map((s) => ({ s, projectId: s.projectId, first: s.first, last: s.last })),
      ...groups.map((g) => ({ g, projectId: g.projectId, ...spanOf(g) })),
    ].filter((x) => x.last >= offset && x.first < offset + count),
    (x) => x.projectId, // en egen rad per kund
  );

  /** Har blocket en kant här att dra i? Inte om den ligger utanför de visade veckorna eller blocket började tidigare. */
  const handleEdge = (g: AllocationGroup, edge: "start" | "end") =>
    edge === "start" ? g.first >= offset && !g.startsBefore : g.last <= offset + count - 1 && !g.endsAfter;

  function commit(g: AllocationGroup, span: Span, move = false) {
    if (span.first === g.first && span.last === g.last) return;
    if (move) {
      onError(null);
      startTransition(async () => {
        setSaved({ key: g.key, span });
        const res = await moveBlock(g.anchorId, weeks[span.first].start);
        if (res.error) onError(res.error);
      });
      return;
    }
    if (!spreadHours(total(g), span.last - span.first + 1)) return onError(tr("För lite tid för att fördela på så många veckor."));
    onError(null);
    startTransition(async () => {
      setSaved({ key: g.key, span });
      const res = await resizeBlock(g.anchorId, weeks[span.first].start, weeks[span.last].start);
      if (res.error) onError(res.error);
    });
  }

  function down(e: React.PointerEvent, g: AllocationGroup, edge: Drag["edge"]) {
    if (pending || e.button !== 0) return;
    // Behållaren med alla staplar: dess bredd delat på antalet visade veckor = en veckas bredd
    const rect = (e.currentTarget as HTMLElement).closest("[data-lanes]")?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId); // fingret/musen följer handtaget även utanför stapeln
    } catch {
      // pekaren finns inte längre (t.ex. avbruten beröring) – dragningen fungerar ändå så länge den är över handtaget
    }
    const grab = offset + weekAt(e.clientX, rect.left, rect.width / count, -offset, lastIndex - offset);
    setDrag({ key: g.key, edge, first: g.first, last: g.last, pointerId: e.pointerId, left: rect.left, width: rect.width / count, moved: false, grab, x: e.clientX });
  }

  function move(e: React.PointerEvent, g: AllocationGroup) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    // Index bland alla veckor; utanför de visade veckorna (mobil) räknas veckorna vidare
    const target = offset + weekAt(e.clientX, drag.left, drag.width, -offset, lastIndex - offset);
    if (drag.edge === "move") {
      // Hela blocket: flytta lika många veckor som pekaren, men inte före första möjliga veckan eller efter den sista
      const len = g.last - g.first;
      const first = Math.max(minStart, Math.min(lastIndex - len, g.first + (target - drag.grab)));
      const moved = drag.moved || Math.abs(e.clientX - drag.x) > 4;
      if (first !== drag.first || moved !== drag.moved) setDrag({ ...drag, first, last: first + len, moved });
      return;
    }
    const span = dragSpan(drag.edge, g.first, g.last, target, 0, lastIndex);
    if (span.first !== drag.first || span.last !== drag.last) setDrag({ ...drag, ...span, moved: true });
  }

  function up(e: React.PointerEvent, g: AllocationGroup) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    setDrag(null);
    if (drag.edge === "move") {
      // Ingen rörelse = ett vanligt klick: öppna veckan man klickade på
      if (!drag.moved) {
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const from = Math.max(g.first, offset);
        const to = Math.min(g.last, offset + count - 1);
        onOpen(weeks[from + weekAt(e.clientX, r.left, r.width / (to - from + 1), 0, to - from)], r);
        return;
      }
      return commit(g, drag, true);
    }
    commit(g, drag);
  }

  function onKey(e: React.KeyboardEvent, g: AllocationGroup, edge: "start" | "end") {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    if (pending) return;
    const step = e.key === "ArrowLeft" ? -1 : 1;
    commit(g, dragSpan(edge, g.first, g.last, (edge === "start" ? g.first : g.last) + step, 0, lastIndex));
  }

  return (
    // Alla staplar i samma behållare (top per bana), så att en stapel som byter bana under dragningen inte tappar fingret
    <div data-lanes className="relative" style={{ height: lanes.length * LANE - 4 }}>
      {lanes.flatMap((lane, n) =>
          lane.map(({ g, s, first, last }) => {
            if (s) return <SprintBar key={s.key} run={s} name={nameOf(s.projectId)} top={n * LANE} offset={offset} count={count} weeks={weeks} onOpen={onOpen} />;
            if (!g) return null;
            const from = Math.max(first, offset);
            const to = Math.min(last, offset + count - 1);
            const openLeft = first < offset || g.startsBefore;
            const openRight = last > offset + count - 1 || g.endsAfter;
            const weeksCount = last - first + 1;
            const name = nameOf(g.projectId);
            const busy = pending && saved[g.key] !== undefined;
            const isDragged = drag?.key === g.key;
            const spread = spreadHours(total(g), weeksCount);
            const perWeek = (spread ?? g.hours).reduce((s, h) => s + h, 0) / weeksCount;
            // Medan blocket dras eller sparas visas den nya fördelningen; annars veckans faktiska timmar
            const preview = isDragged || busy;
            const weekHours = Array.from({ length: to - from + 1 }, (_, k) => hoursAt(g.projectId, from + k));
            const allSame = weekHours.every((h) => Math.abs(h - weekHours[0]) < 0.01);
            const hoursLabel = preview
              ? weeksCount > 1
                ? tr("{n} h/v", { n: num(perWeek) })
                : tr("{n} h", { n: num(total(g)) })
              : allSame
                ? tr(weekHours.length > 1 ? "{n} h/v" : "{n} h", { n: num(weekHours[0]) })
                : weekHours.map((h, k) => tr("v. {n}: {h} h", { n: weeks[from + k].number, h: num(h) })).join(", ");
            const range = weeksCount > 1 ? tr("v. {a}–{b}", { a: weeks[first].number, b: weeks[last].number }) : tr("v. {n}", { n: weeks[first].number });
            const resizable = canManage && g.resizable;
            // Hela blocket går att flytta om det inte redan har börjat
            const movable = resizable && !g.startsBefore && g.first >= minStart;
            const handle = (edge: "start" | "end") => (
              <span
                role="slider"
                tabIndex={0}
                aria-label={edge === "start" ? tr("Första veckan för {name}", { name }) : tr("Sista veckan för {name}", { name })}
                aria-valuemin={edge === "start" ? 0 : first}
                aria-valuemax={edge === "start" ? last : lastIndex}
                aria-valuenow={edge === "start" ? first : last}
                aria-valuetext={tr("v. {n}", { n: weeks[edge === "start" ? first : last].number })}
                title={tr("Dra för att ändra antal veckor")}
                onPointerDown={(e) => down(e, g, edge)}
                onPointerMove={(e) => move(e, g)}
                onPointerUp={(e) => up(e, g)}
                onPointerCancel={() => setDrag(null)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => onKey(e, g, edge)}
                className={`absolute inset-y-0 z-10 flex w-4 cursor-ew-resize touch-none items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-3 ${
                  edge === "start" ? "left-0 rounded-l-md" : "right-0 rounded-r-md"
                }`}
              >
                <span
                  aria-hidden
                  className={`h-3.5 w-[3px] rounded-full bg-primary/50 transition-opacity [@media(hover:none)]:opacity-100 ${
                    isDragged ? "opacity-100" : "opacity-0 group-hover/bar:opacity-100"
                  }`}
                />
              </span>
            );
            return (
              <div
                key={g.key}
                className={`group/bar absolute h-7 ${isDragged || busy ? "transition-[left,width,top] duration-150" : ""} ${busy ? "opacity-60" : ""} ${isDragged ? "z-20" : ""}`}
                style={{ top: n * LANE, left: `calc(${((from - offset) / count) * 100}% + 2px)`, width: `calc(${((to - from + 1) / count) * 100}% - 4px)` }}
              >
                <button
                  type="button"
                  aria-busy={busy}
                  aria-label={tr("{name}, {range}, {hours}", { name, range, hours: hoursLabel })}
                  title={[name, g.note, range, movable ? tr("Dra för att flytta, klicka för att öppna veckan") : null].filter(Boolean).join(" · ")}
                  onPointerDown={movable ? (e) => down(e, g, "move") : undefined}
                  onPointerMove={movable ? (e) => move(e, g) : undefined}
                  onPointerUp={movable ? (e) => up(e, g) : undefined}
                  onPointerCancel={movable ? () => setDrag(null) : undefined}
                  onClick={(e) => {
                    // Musklick sköts av pointerup när blocket går att flytta; tangentbordet (Enter/mellanslag) kommer hit
                    if (movable && e.detail !== 0) return;
                    const r = e.currentTarget.getBoundingClientRect();
                    const i = from + weekAt(e.clientX, r.left, r.width / (to - from + 1), 0, to - from);
                    onOpen(weeks[i], r);
                  }}
                  className={`flex size-full items-center gap-2 border border-primary-200 bg-primary-soft px-2.5 text-left text-xs text-primary transition-shadow hover:border-primary/40 ${
                    openLeft ? "rounded-l-none border-l-0" : "rounded-l-md"
                  } ${openRight ? "rounded-r-none border-r-0" : "rounded-r-md"} ${isDragged ? "shadow-md ring-2 ring-primary/30" : ""} ${resizable ? "sm:px-3" : ""} ${movable ? (isDragged && drag.edge === "move" && drag.moved ? "cursor-grabbing" : "cursor-grab") : ""}`}
                >
                  {preview ? (
                    <>
                      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                      <span className="shrink-0 tabular-nums opacity-80">{isDragged ? `${range} · ${hoursLabel}` : hoursLabel}</span>
                    </>
                  ) : (
                    <BarLabel name={name} hours={weekHours} sprint={weekHours.map((_, k) => sprintAt(g.projectId, from + k) > 0)} />
                  )}
                </button>
                {/* Handtagen avgörs av blockets sparade spann: drar man förbi de synliga veckorna (mobil) ligger
                    handtaget kvar vid kanten, annars tappar man fingret mitt i dragningen */}
                {resizable && (handleEdge(g, "start") || (isDragged && drag.edge === "start")) && handle("start")}
                {resizable && (handleEdge(g, "end") || (isDragged && drag.edge === "end")) && handle("end")}
              </div>
            );
          }),
      )}
    </div>
  );
}

/**
 * Stapelns text: namnet och timmarna. Samma timmar alla veckor = "X h/v"; olika = varje veckas
 * siffra under sin vecka, precis som i veckorutan.
 */
function BarLabel({ name, hours, sprint }: { name: string; hours: number[]; /** Veckor där sprinttid ingår – får en flagga */ sprint?: boolean[] }) {
  const tr = useT();
  const flag = (on?: boolean) => on && <Flag size={10} className="shrink-0 opacity-70" aria-label={tr("inkl. sprinttid")} />;
  const allSame = hours.every((h, k) => Math.abs(h - hours[0]) < 0.01 && !!sprint?.[k] === !!sprint?.[0]);
  if (allSame)
    return (
      <>
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        {flag(sprint?.[0])}
        <span className="shrink-0 tabular-nums opacity-80">{tr(hours.length > 1 ? "{n} h/v" : "{n} h", { n: num(hours[0]) })}</span>
      </>
    );
  return (
    <span className="grid min-w-0 flex-1 items-center" style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}>
      {hours.map((h, k) => (
        <span key={k} className="flex min-w-0 items-center gap-1 pr-2">
          {k === 0 && <span className="mr-1 min-w-0 flex-1 truncate font-medium">{name}</span>}
          <span className="ml-auto" />
          {flag(sprint?.[k])}
          <span className="shrink-0 tabular-nums opacity-80">{tr("{n} h", { n: num(h) })}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * Sprinttid som stapel: räknas fram ur sprintarnas ärenden och fylls i automatiskt. Ser annorlunda
 * ut än allokeringar (neutral, streckad kant, flagga som på brädet) och går inte att dra i – tiden
 * ändras i veckorutan eller genom sprinten.
 */
function SprintBar({
  run,
  name,
  top,
  offset,
  count,
  weeks,
  onOpen,
}: {
  run: SprintRun;
  name: string;
  top: number;
  offset: number;
  count: number;
  weeks: AllocationWeek[];
  onOpen: (week: AllocationWeek, rect: DOMRect) => void;
}) {
  const tr = useT();
  const from = Math.max(run.first, offset);
  const to = Math.min(run.last, offset + count - 1);
  const hours = run.hours.slice(from - run.first, to - run.first + 1);
  const openLeft = run.first < offset;
  const openRight = run.last > offset + count - 1;
  const range = run.first === run.last ? tr("v. {n}", { n: weeks[run.first].number }) : tr("v. {a}–{b}", { a: weeks[run.first].number, b: weeks[run.last].number });
  return (
    <div className="absolute h-7" style={{ top, left: `calc(${((from - offset) / count) * 100}% + 2px)`, width: `calc(${((to - from + 1) / count) * 100}% - 4px)` }}>
      <button
        type="button"
        aria-label={tr("Sprinttid för {name}, {range}", { name, range })}
        title={tr("Sprinttid för {name}, {range} – räknas fram ur sprintens ärenden", { name, range })}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onOpen(weeks[from + weekAt(e.clientX, r.left, r.width / (to - from + 1), 0, to - from)], r);
        }}
        className={`flex size-full items-center gap-1.5 border border-dashed border-line-strong bg-subtle px-2.5 text-left text-xs text-ink-2 hover:border-muted ${
          openLeft ? "rounded-l-none border-l-0" : "rounded-l-md"
        } ${openRight ? "rounded-r-none border-r-0" : "rounded-r-md"}`}
      >
        <Flag size={11} className="shrink-0 opacity-70" aria-hidden />
        <BarLabel name={name} hours={hours} />
      </button>
    </div>
  );
}

function Cell({
  total,
  capacity,
  active,
  label,
  onClick,
}: {
  total: number;
  capacity: number;
  active: boolean;
  label: string;
  onClick: (rect: DOMRect) => void;
}) {
  const tr = useT();
  const ratio = capacity > 0 ? total / capacity : 0;
  const tone =
    ratio > 1.001 ? "bg-alert/15 text-ink font-medium" : ratio >= 0.85 ? "bg-sun-100 text-sun-900" : total > 0 ? "text-ink" : "text-muted";
  const bar = ratio > 1.001 ? "bg-alert" : ratio >= 0.85 ? "bg-sun-700" : "bg-primary-200";

  return (
    <button
      type="button"
      data-alloc-cell
      aria-label={tr("{label}: {n} av {max} timmar", { label, n: num(total), max: num(capacity) })}
      aria-expanded={active}
      onClick={(e) => onClick(e.currentTarget.getBoundingClientRect())}
      className={`relative flex h-12 w-full flex-col items-center justify-center overflow-hidden rounded-md transition-colors hover:bg-subtle ${tone} ${
        active ? "ring-2 ring-primary" : ""
      }`}
    >
      {total > 0 ? (
        <span className="text-lg font-medium tabular-nums">
          {Math.round(ratio * 100)}
          <span className="ml-0.5 text-sm font-normal opacity-60">%</span>
        </span>
      ) : (
        <span aria-hidden>–</span>
      )}
      {total > 0 && (
        <span className="absolute inset-x-2 bottom-1.5 h-0.5 rounded-full bg-line">
          <span className={`block h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        </span>
      )}
    </button>
  );
}


function CellPopover({
  open,
  items,
  projects,
  tasks,
  canManage,
  onBlock,
  onClose,
}: {
  open: Open;
  items: AllocationItem[];
  projects: AllocationView["projects"];
  tasks: AllocationView["tasks"];
  canManage: boolean;
  onBlock: () => void;
  onClose: () => void;
}) {
  const tr = useT();
  const { person, week, rect } = open;
  const ref = useRef<HTMLDivElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  useFocusTrap(ref, undefined, "container"); // fokus in i rutan, och tillbaka till cellen när den stängs
  const total = items.reduce((s, i) => s + i.sprint + i.block, 0);
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? tr("Okänd kund");
  // En kund med 0 h och inga allokeringar visas inte – den är borttagen för veckan
  const rows = items.filter((i) => i.sprint > 0 || i.blocks.length > 0);

  /**
   * Sätter kundens totala timmar för veckan. Sprinttiden är den rörliga delen: mer tid läggs där
   * (eller på första allokeringen om det inte finns någon sprint), mindre tid tas först från sprinten
   * och sedan från allokeringarna.
   */
  async function setProjectHours(i: AllocationItem, target: number): Promise<{ error?: string }> {
    const blockSum = i.blocks.reduce((s, b) => s + b.hours, 0);
    // Kunden har ingen egen sprinttid den här veckan men allokeringar: all tid hör till allokeringarna.
    // En kvarglömd sprintjustering (t.ex. från när kunden togs bort en vecka) flyttas in i dem, så att
    // ändringen alltid landar i blocket – och blocket delas vid veckan precis som annars.
    if (i.sprintAuto < 0.04 && i.blocks.length > 0) {
      if (Math.abs(target - (i.sprint + blockSum)) < 0.04 && !i.sprintAdjusted) return {};
      if (i.sprintAdjusted || i.sprint > 0) {
        const res = await saveSprintHours(person.id, i.projectId, week.start, null);
        if (res.error) return res;
      }
      return setBlockHours(i, target);
    }
    if (Math.abs(target - (i.sprint + blockSum)) < 0.04) return {};
    const hasSprint = i.sprint > 0 || i.sprintAuto > 0 || i.sprintAdjusted;
    if (target >= blockSum && (hasSprint || i.blocks.length === 0)) {
      const sprintHours = target - blockSum;
      // 0 h utan någon uträknad sprinttid: ta bort justeringen helt i stället för att spara en tom rad
      return saveSprintHours(person.id, i.projectId, week.start, sprintHours < 0.04 && i.sprintAuto < 0.04 ? null : sprintHours);
    }
    if (hasSprint && i.sprint > 0 && target < blockSum) {
      const res = await saveSprintHours(person.id, i.projectId, week.start, 0);
      if (res.error) return res;
    }
    return setBlockHours(i, target);
  }

  /** Sätter allokeringarnas summa för veckan: mer tid läggs på den första, mindre tas i tur och ordning. */
  async function setBlockHours(i: AllocationItem, target: number): Promise<{ error?: string }> {
    const blockSum = i.blocks.reduce((s, b) => s + b.hours, 0);
    if (Math.abs(target - blockSum) < 0.04 || i.blocks.length === 0) return {};
    if (target >= blockSum) return updateBlock(i.blocks[0].id, i.blocks[0].hours + (target - blockSum));
    let left = target;
    for (const b of i.blocks) {
      const keep = Math.min(b.hours, left);
      left -= keep;
      if (Math.abs(keep - b.hours) < 0.01) continue;
      const res = await updateBlock(b.id, keep); // 0 tar bort allokeringen
      if (res.error) return res;
    }
    return {};
  }

  // Stäng vid klick utanför, Esc eller när sidan rullas (rutan flyttar sig då)
  useEffect(() => {
    const outside = (e: Event) => !ref.current?.contains(e.target as Node);
    // Klick på en annan ruta byter i stället för att stänga
    const down = (e: MouseEvent) => outside(e) && !(e.target as Element).closest?.("[data-alloc-cell]") && onClose();
    const scroll = (e: Event) => outside(e) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  function run(task: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      const res = await task();
      if (res.error) setError(res.error);
    });
  }

  // Placera under rutan, men inom fönstret
  const width = Math.min(380, window.innerWidth - 32);
  const left = Math.max(16, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 16));
  const below = rect.bottom + 8;
  const style =
    below + 420 > window.innerHeight
      ? { left, bottom: window.innerHeight - rect.top + 8, width, maxHeight: rect.top - 24 }
      : { left, top: below, width, maxHeight: window.innerHeight - below - 16 };

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-label={tr("{name}, vecka {n}", { name: person.full_name ?? tr("Person"), n: week.number })}
      style={style}
      className="fixed z-40 overflow-y-auto rounded-xl border border-line bg-surface p-4 shadow-lg"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-baseline gap-2 font-medium text-ink">
          {tr("Vecka {n}", { n: week.number })}
          <span className="text-xs font-normal text-muted">{tr("{a} av {b} h", { a: num(total), b: num(person.capacity) })}</span>
        </h3>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={16} />
        </button>
      </div>

      {rows.length > 0 && (
        <ul className="mt-4">
          {/* En rad per kund: uträknad sprinttid och allokerad tid läggs ihop */}
          {rows.flatMap((i) => {
            const name = nameOf(i.projectId);
            const details = i.blocks.flatMap((b) => [b.taskId ? tasks.find((t) => t.id === b.taskId)?.label : null, b.note]).filter(Boolean) as string[];
            const sprint = sprintPart(i);
            const alloc = allocPart(i);
            // En rad per stapel: sprinttiden (räknas fram ur sprinten) och den allokerade tiden var för sig
            const parts: { kind: "sprint" | "alloc"; hours: number }[] = [];
            if (i.blocks.length > 0 || alloc > 0) parts.push({ kind: "alloc", hours: alloc });
            if (sprint > 0) parts.push({ kind: "sprint", hours: sprint });
            return parts.map(({ kind, hours }) => {
              const save = (h: number) =>
                kind === "sprint"
                  ? saveSprintHours(person.id, i.projectId, week.start, h)
                  : i.sprintAuto >= 0.04
                    ? setBlockHours(i, h) // sprinten rörs inte
                    : setProjectHours(i, h); // tar också hand om en kvarglömd justering
              return (
                <li key={`${i.projectId}-${kind}`} className="flex items-center gap-2 border-t border-line py-2 first:border-t-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate text-sm text-ink">
                      {kind === "sprint" && <Flag size={12} className="shrink-0 text-muted" aria-hidden />}
                      <span className="truncate">{name}</span>
                    </div>
                    {kind === "sprint" ? (
                      <div className="truncate text-xs text-muted">{tr("Sprinttid – räknas fram ur sprinten")}</div>
                    ) : (
                      details.map((d, n) => (
                        <div key={n} className="truncate text-xs text-muted">
                          {d}
                        </div>
                      ))
                    )}
                  </div>
                  <HoursInput
                    key={hours}
                    value={hours}
                    label={kind === "sprint" ? tr("Sprinttid för {name}", { name }) : tr("Timmar för {name}", { name })}
                    disabled={pending || !canManage}
                    onSave={(h) => run(() => save(h))}
                  />
                  <span className="text-xs text-muted">h</span>
                  {canManage && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => save(0))}
                      aria-label={kind === "sprint" ? tr("Ta bort sprinttid för {name}", { name }) : tr("Ta bort allokering för {name}", { name })}
                      className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink disabled:text-disabled-ink"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </li>
              );
            });
          })}
        </ul>
      )}

      {rows.length === 0 && <p className="mt-4 text-sm text-muted">{tr("Inget planerat den här veckan.")}</p>}

      {error && <Notice tone="error" className="mt-3">{error}</Notice>}

      {canManage && (
        <button
          type="button"
          onClick={onBlock}
          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink hover:bg-subtle"
        >
          <Plus size={14} aria-hidden /> {tr("Allokera tid")}
        </button>
      )}
    </div>
  );
}

/** Allokera tid för personen och veckan man klickade på: kund, ärende, kommentar och timmar. */
function BlockDialog({
  view,
  initial,
  onClose,
}: {
  view: AllocationView;
  initial: { personId: string; week: string };
  onClose: () => void;
}) {
  const tr = useT();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const personId = initial.personId; // dialogen öppnas alltid från en persons ruta
  const [projectId, setProjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [note, setNote] = useState("");
  const [hours, setHours] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  // Ärende-fältet visas bara när kunden har minst ett ärende
  const projectTasks = projectId ? view.tasks.filter((t) => t.projectId === projectId) : [];
  // Tiden läggs alltid på veckan man öppnade (blocket kan sedan dras ut eller flyttas i rutnätet)
  const week = view.weeks.find((w) => w.start === initial.week);

  function submit() {
    const h = Number(hours.replace(",", "."));
    if (!personId) return setError(tr("Välj person."));
    if (!projectId) return setError(tr("Välj en kund."));
    if (!(h > 0)) return setError(tr("Ange timmar."));
    setError(null);
    startTransition(async () => {
      const res = await addBlock({ userId: personId, projectId, weeks: [initial.week], hoursPerWeek: h, note, taskId: taskId || null });
      if (res.error) setError(res.error);
      else onClose();
    });
  }

  const field = "w-full rounded-lg border border-line bg-transparent px-3 py-2 outline-none focus:border-primary";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={tr("Allokera tid")} tabIndex={-1} className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-lg">
        <div className="flex items-center justify-between">
          <h2 className="flex items-baseline gap-2 font-display text-lg font-medium text-ink">
            {tr("Allokera tid")}
            {week && <span className="text-sm font-normal text-muted">{tr("v. {n}", { n: week.number })} · {week.label}</span>}
          </h2>
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={16} />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <SearchSelect
            label={tr("Kund")}
            placeholder={tr("Välj kund…")}
            options={view.projects.map((p) => ({ value: p.id, label: p.name }))}
            value={projectId}
            onChange={(v) => {
              setProjectId(v);
              setTaskId("");
            }}
            disabled={pending}
          />
          {projectTasks.length > 0 && (
            <SearchSelect
              label={tr("Ärende (valfritt)")}
              placeholder={tr("Inget ärende")}
              options={projectTasks.map((t) => ({ value: t.id, label: t.label }))}
              value={taskId}
              onChange={setTaskId}
              disabled={pending}
            />
          )}
          <label className="block text-sm text-ink-2">
            {tr("Kommentar")}
            <input
              value={note}
              maxLength={300}
              disabled={pending}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tr("t.ex. Workshop med kund")}
              className={`mt-1 ${field} placeholder:text-muted`}
            />
          </label>
          <label className="block text-sm text-ink-2">
            {tr("Timmar")}
            <input
              inputMode="decimal"
              value={hours}
              disabled={pending}
              onChange={(e) => setHours(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder={tr("t.ex. 8")}
              className={`mt-1 ${field} placeholder:text-muted`}
            />
          </label>
        </div>

        {error && <Notice tone="error" className="mt-4">{error}</Notice>}

        <div className="mt-6 flex items-center justify-end gap-3">
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-subtle">
              {tr("Avbryt")}
            </button>
            <button
              aria-busy={pending}
              type="button"
              onClick={submit}
              disabled={pending}
              className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {pending ? tr("Sparar…") : tr("Allokera")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Timmar som går att ändra direkt i listan. Sparas med Enter eller när fältet lämnas. */
/** Timmar som går att skriva in direkt i raden. Sparas när fältet lämnas eller med Enter. */
function HoursInput({ value, label, disabled, onSave }: { value: number; label: string; disabled: boolean; onSave: (hours: number) => void }) {
  const [text, setText] = useState(value > 0 ? num(value) : "");

  function commit() {
    const hours = text.trim() === "" ? 0 : Number(text.replace(",", "."));
    if (!Number.isFinite(hours) || hours < 0) return setText(value > 0 ? num(value) : "");
    if (Math.abs(hours - value) > 0.04) onSave(hours);
  }

  return (
    <input
      inputMode="decimal"
      aria-label={label}
      value={text}
      placeholder="0"
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="w-14 rounded-md border border-transparent px-1.5 py-0.5 text-right text-ink outline-none placeholder:text-muted hover:border-line focus:border-primary"
    />
  );
}
