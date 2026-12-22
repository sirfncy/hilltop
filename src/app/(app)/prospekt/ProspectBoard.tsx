"use client";

import { activitiesFor, forgetActivities } from "./activityCache";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Building2, Columns3, CornerDownRight, Plus, Rows3, Search } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Segmented } from "@/components/Segmented";
import { PersonFilter } from "@/components/PersonFilter";
import { AssigneeMenu } from "@/components/AssigneeMenu";
import { Notice } from "@/components/Notice";
import { useClickOutside } from "@/components/TaskBits";
import { useLocale, useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { dateLocale } from "@/lib/i18n";
import { formatInTz } from "@/lib/timezone";
import { createProspect, moveProspect, updateProspect } from "@/lib/actions/prospects";
import { PROSPECT_STATUSES, formatKr, formatKrShort, isOpen, type Prospect, type ProspectPatch, type ProspectStatus } from "@/lib/prospects";
import type { Person } from "@/lib/types";
import { FollowUpChip, StatusDot, StatusPicker } from "./ProspectBits";
import { ProspectPanel } from "./ProspectPanel";
import { RollingNumber } from "@/components/RollingNumber";
import { safeAction } from "@/lib/safeAction";

type DropTarget = { status: ProspectStatus; index: number };
type View = "board" | "list";

const byOrder = (a: Prospect, b: Prospect) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);

/**
 * Prospekt: tavla (kanban) eller lista, samma sökning och filter i båda. Klick öppnar prospektet i en panel.
 * Ändringar visas direkt och sparas i bakgrunden; går något fel hoppar det tillbaka.
 */
export function ProspectBoard({
  prospects: serverProspects,
  people,
  meId,
  isAdmin,
  today,
  demo,
  initialOpen = null,
}: {
  prospects: Prospect[];
  people: Person[];
  meId: string | null;
  /** Bara admin kan göra om ett prospekt till kund (samma regel som Ny kund) */
  isAdmin: boolean;
  /** Användarens datum idag, YYYY-MM-DD */
  today: string;
  demo: boolean;
  /** Prospekt att öppna direkt (?prospekt=id) */
  initialOpen?: string | null;
}) {
  const tr = useT();
  const locale = dateLocale(useLocale());
  // Servern skickar ny data efter varje ändring – då gäller den
  const [items, setItems] = useState(serverProspects);
  const [synced, setSynced] = useState(serverProspects);
  if (synced !== serverProspects) {
    setSynced(serverProspects);
    setItems(serverProspects);
  }
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [owners, setOwners] = useState<Set<string>>(new Set());
  const [dueOnly, setDueOnly] = useState(false);
  const [view, setView] = useState<View>("board");
  const [openId, setOpenId] = useState<string | null>(initialOpen);
  // Dragit till Vunnen: panelen öppnas med "Gör till kund" framme
  const [convertFor, setConvertFor] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- valet läses efter första rendern så att servern och webbläsaren visar samma sak
    if (localStorage.getItem("prospekt-vy") === "list") setView("list");
  }, []);
  const chooseView = (v: View) => {
    setView(v);
    localStorage.setItem("prospekt-vy", v);
  };

  // Öppet prospekt i adressen, så att länken går att dela och bakåt-knappen stänger panelen
  useEffect(() => {
    const url = new URL(window.location.href);
    if (openId) url.searchParams.set("prospekt", openId);
    else url.searchParams.delete("prospekt");
    window.history.replaceState(window.history.state, "", url);
  }, [openId]);

  const isDue = (p: Prospect) => isOpen(p.status) && p.follow_up_on != null && p.follow_up_on <= today;
  const q = query.trim().toLowerCase();
  const visible = (p: Prospect) =>
    (!q ||
      p.name.toLowerCase().includes(q) ||
      p.contacts.some((c) => [c.name, c.email, c.title].some((v) => v?.toLowerCase().includes(q))) ||
      (p.next_step ?? "").toLowerCase().includes(q)) &&
    (owners.size === 0 || owners.has(p.owner_id ?? "none")) &&
    (!dueOnly || isDue(p));

  const inColumn = (status: ProspectStatus, list = items) => list.filter((p) => p.status === status).sort(byOrder);
  const shown = (status: ProspectStatus) => inColumn(status).filter(visible);

  const open = items.filter((p) => isOpen(p.status));
  const pipelineValue = open.reduce((sum, p) => sum + (p.value ?? 0), 0);
  const due = items.filter(isDue);
  const overdue = due.filter((p) => p.follow_up_on! < today).length;

  /** Ändrar ett prospekt direkt i vyn och sparar sedan. Går det fel återställs det, och felet är svaret. */
  async function patch(id: string, change: ProspectPatch): Promise<string | undefined> {
    const before = items.find((p) => p.id === id);
    if (!before) return;
    setItems((cur) => cur.map((p) => (p.id === id ? { ...p, ...change } : p)));
    const res = await safeAction(updateProspect(id, change));
    if (res.error) {
      setItems((cur) => cur.map((p) => (p.id === id ? { ...p, ...pick(before, change) } : p)));
      setError(res.error);
    } else setError(null);
    return res.error;
  }

  /** Byter status (från listan eller panelen): läggs sist i den nya kolumnen */
  function setStatus(id: string, status: ProspectStatus): Promise<string | undefined> {
    const p = items.find((x) => x.id === id);
    if (!p || p.status === status) return Promise.resolve(undefined);
    return dropAt(p, { status, index: inColumn(status).length });
  }

  /** Lägger kortet på en plats i en kolumn. Klart när flytten är sparad (svaret är felet, om det inte gick). */
  async function dropAt(card: Prospect, to: DropTarget): Promise<string | undefined> {
    const current = inColumn(to.status);
    const oldIndex = current.findIndex((p) => p.id === card.id);
    // to.index gäller det som syns (kan vara filtrerat) – översätt till hela kolumnen
    const seen = shown(to.status);
    const anchor = seen[to.index];
    const last = seen[seen.length - 1];
    const wanted = anchor ? current.findIndex((p) => p.id === anchor.id) : last ? current.findIndex((p) => p.id === last.id) + 1 : current.length;
    const index = oldIndex !== -1 && oldIndex < wanted ? wanted - 1 : wanted;
    const column = current.filter((p) => p.id !== card.id);
    column.splice(index, 0, { ...card, status: to.status });
    const updated = new Map(column.map((p, i) => [p.id, { ...p, sort_order: i }]));
    const before = new Map(items.filter((p) => updated.has(p.id)).map((p) => [p.id, p]));
    if (oldIndex === index && card.status === to.status) {
      reset();
      return;
    }

    setItems((cur) => cur.map((p) => updated.get(p.id) ?? p));
    setError(null);
    reset();
    if (card.status !== to.status) forgetActivities(card.id); // statusbytet hamnar i loggen
    if (to.status === "vunnen" && card.status !== "vunnen" && !card.project_id && isAdmin) {
      setConvertFor(card.id);
      setOpenId(card.id);
    }
    const res = await safeAction(moveProspect(card.id, to.status, column.map((p) => p.id)));
    if (res.error) {
      // Bara platsen backas, så att annat som hann ändras på korten står kvar
      setItems((cur) =>
        cur.map((p) => {
          const old = before.get(p.id);
          return old ? { ...p, status: old.status, sort_order: old.sort_order } : p;
        }),
      );
      setConvertFor((id) => (id === card.id ? null : id));
      setError(res.error);
    }
    return res.error;
  }

  function reset() {
    setDragId(null);
    setTarget(null);
  }
  const moveTarget = (status: ProspectStatus, index: number) =>
    setTarget((prev) => (prev && prev.status === status && prev.index === index ? prev : { status, index }));

  /** Alt + pil vänster/höger flyttar kortet sist i grannkolumnen */
  function moveByKey(card: Prospect, step: -1 | 1) {
    const from = PROSPECT_STATUSES.findIndex((s) => s.key === card.status);
    const to = PROSPECT_STATUSES[from + step];
    if (!to) return;
    void dropAt(card, { status: to.key, index: shown(to.key).length });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-prospect-id="${card.id}"]`)?.focus());
  }

  async function add(name: string, status: ProspectStatus, openAfter = false): Promise<string | void> {
    const res = await safeAction(createProspect(name, status));
    if (res.error || !res.id) return res.error ?? tr("Prospektet kunde inte sparas.");
    setError(null);
    const first = inColumn(status)[0];
    const me = people.find((p) => p.id === meId);
    const created: Prospect = {
      id: res.id,
      name: name.trim(),
      status,
      sort_order: (first?.sort_order ?? 1) - 1,
      owner_id: meId,
      value: null,
      website: null,
      description: null,
      next_step: null,
      follow_up_on: null,
      project_id: null,
      project_name: null,
      contacts: [],
      created_at: new Date().toISOString(),
      created_by_name: me ? (me.full_name ?? me.email) : null,
      last_activity_at: null,
    };
    setItems((cur) => (cur.some((p) => p.id === created.id) ? cur : [...cur, created]));
    if (openAfter) setOpenId(created.id);
  }

  const openProspect = items.find((p) => p.id === openId) ?? null;
  const filtering = q !== "" || owners.size > 0 || dueOnly;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title={tr("Prospekt")} actions={<NewProspect onCreate={(name) => add(name, "ny", true)} />} />

      {/* Läget i pipelinen: värde och vad som behöver göras. Klick på uppföljningar filtrerar fram dem. */}
      <div className="mb-5 flex flex-wrap items-center gap-x-8 gap-y-3">
        <Stat label={tr("Öppen pipeline")} value={pipelineValue > 0 ? formatKr(pipelineValue, locale) : "–"} hint={tr("{n} prospekt", { n: open.length })} />
        <Stat label={tr("Vunna")} value={String(items.filter((p) => p.status === "vunnen").length)} hint={tr("totalt")} />
        <button
          type="button"
          aria-pressed={dueOnly}
          onClick={() => setDueOnly((v) => !v)}
          className={`-mx-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-subtle ${dueOnly ? "bg-primary-soft" : ""}`}
        >
          <Stat
            label={tr("Att följa upp")}
            value={String(due.length)}
            hint={overdue > 0 ? tr("{n} försenade", { n: overdue }) : due.length ? tr("idag") : tr("inget just nu")}
            alert={overdue > 0}
          />
        </button>
      </div>

      {error && <Notice tone="error" className="mb-3">{error}</Notice>}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative block">
          <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Sök företag eller kontakt…")}
            aria-label={tr("Sök prospekt")}
            className="w-60 rounded-md border border-line bg-surface py-1.5 pl-8 pr-2 text-sm outline-none placeholder:text-muted focus:border-primary"
          />
        </label>
        <div className="ml-2">
          <PersonFilter people={people} assigned={new Set(items.map((p) => p.owner_id ?? "none"))} value={owners} onChange={setOwners} />
        </div>
        {dueOnly && (
          <button type="button" onClick={() => setDueOnly(false)} className="rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink">
            {tr("Visa alla")}
          </button>
        )}
        <Segmented
          label={tr("Vy")}
          size="sm"
          className="ml-auto"
          value={view}
          onChange={chooseView}
          options={[
            { value: "board", label: tr("Tavla"), icon: <Columns3 size={15} />, iconOnly: true },
            { value: "list", label: tr("Lista"), icon: <Rows3 size={15} />, iconOnly: true },
          ]}
        />
      </div>

      {demo && <p className="mb-3 text-xs text-muted">{tr("Demoläge – ändringar finns kvar tills du laddar om sidan.")}</p>}

      {view === "board" ? (
        <div className="-mx-1 flex min-h-[420px] flex-1 gap-3 overflow-x-auto px-1 pb-2">
          {PROSPECT_STATUSES.map((s) => {
            const list = shown(s.key);
            const sum = list.reduce((acc, p) => acc + (p.value ?? 0), 0);
            const isTarget = target?.status === s.key;
            const closed = !isOpen(s.key);
            return (
              <section
                key={s.key}
                aria-label={tr(s.label)}
                className={`flex shrink-0 flex-col rounded-xl bg-subtle ${closed ? "w-64" : "w-[17rem]"}`}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.dropzone) moveTarget(s.key, list.length);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const card = items.find((p) => p.id === dragId);
                  if (card && target) void dropAt(card, target);
                  else reset();
                }}
              >
                <header className="flex items-center gap-2 px-3 pb-2 pt-3">
                  <StatusDot status={s.key} />
                  <h2 className="text-sm font-medium">{tr(s.label)}</h2>
                  <span className="text-xs text-muted">{list.length}</span>
                  {sum > 0 && <span className="ml-auto text-xs tabular-nums text-muted">{formatKrShort(sum, locale)}</span>}
                </header>
                <ol data-dropzone="true" className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                  {list.map((p, i) => (
                    <li
                      key={p.id}
                      onDragOver={(e) => {
                        if (!dragId) return;
                        e.preventDefault();
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        moveTarget(s.key, e.clientY > rect.top + rect.height / 2 ? i + 1 : i);
                      }}
                    >
                      {isTarget && target.index === i && <DropLine />}
                      <Card
                        prospect={p}
                        people={people}
                        today={today}
                        dragging={dragId === p.id}
                        onOpen={() => setOpenId(p.id)}
                        onOwner={(owner_id) => patch(p.id, { owner_id })}
                        onDragStart={() => setDragId(p.id)}
                        onDragEnd={reset}
                        onMoveBy={(step) => moveByKey(p, step)}
                      />
                    </li>
                  ))}
                  {isTarget && target.index === list.length && <DropLine />}
                  {list.length === 0 && !target && (
                    <li data-dropzone="true" className="rounded-lg border border-dashed border-line-strong px-3 py-6 text-center text-xs text-muted">
                      {filtering ? tr("Inga träffar") : closed ? tr("Inga än") : tr("Inga prospekt")}
                    </li>
                  )}
                </ol>
                {!closed && <AddInline onAdd={(name) => add(name, s.key)} />}
              </section>
            );
          })}
        </div>
      ) : (
        <ProspectList
          items={items.filter(visible)}
          people={people}
          today={today}
          openId={openId}
          empty={filtering ? tr("Inga träffar.") : tr("Inga prospekt än.")}
          onOpen={setOpenId}
          onStatus={setStatus}
          onOwner={(id, owner_id) => patch(id, { owner_id })}
        />
      )}

      {openProspect && (
        <ProspectPanel
          key={openProspect.id}
          prospect={openProspect}
          people={people}
          meId={meId}
          isAdmin={isAdmin}
          today={today}
          startConverting={convertFor === openProspect.id}
          onPatch={(change) => patch(openProspect.id, change)}
          onStatus={(status) => setStatus(openProspect.id, status)}
          onLocal={(change) => setItems((cur) => cur.map((p) => (p.id === openProspect.id ? { ...p, ...change } : p)))}
          onDeleted={() => {
            setItems((cur) => cur.filter((p) => p.id !== openProspect.id));
            setOpenId(null);
          }}
          onClose={() => {
            setOpenId(null);
            setConvertFor(null);
          }}
        />
      )}
    </div>
  );
}

/** Värdena i `before` för just de fält som ändrades */
function pick(before: Prospect, change: ProspectPatch): Partial<Prospect> {
  return Object.fromEntries(Object.keys(change).map((k) => [k, before[k as keyof Prospect]]));
}

function Stat({ label, value, hint, alert = false }: { label: string; value: string; hint: string; alert?: boolean }) {
  return (
    <span className="block">
      <span className="block text-xs text-muted">{label}</span>
      <span className="mt-0.5 flex items-baseline gap-2">
        <span className="font-display text-xl font-medium tabular-nums"><RollingNumber value={value} /></span>
        <span className={`text-xs ${alert ? "text-alert" : "text-muted"}`}>{hint}</span>
      </span>
    </span>
  );
}

function Card({
  prospect: p,
  people,
  today,
  dragging,
  onOpen,
  onOwner,
  onDragStart,
  onDragEnd,
  onMoveBy,
}: {
  prospect: Prospect;
  people: Person[];
  today: string;
  dragging: boolean;
  onOpen: () => void;
  onOwner: (id: string | null) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMoveBy: (step: -1 | 1) => void;
}) {
  const tr = useT();
  const locale = dateLocale(useLocale());
  const contact = p.contacts[0];
  const closed = !isOpen(p.status);
  return (
    <article
      role="button"
      tabIndex={0}
      data-prospect-id={p.id}
      aria-label={`${p.name}. ${tr("Öppna")}`}
      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
      title={tr("Alt + pil vänster/höger flyttar kortet")}
      onClick={onOpen}
      onPointerEnter={() => void activitiesFor(p.id)}
      onFocus={() => void activitiesFor(p.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          onMoveBy(e.key === "ArrowLeft" ? -1 : 1);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      draggable
      data-drag-id={p.id}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", p.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`cursor-pointer rounded-lg border border-line bg-surface px-3 py-2.5 shadow-card transition-opacity hover:border-line-strong ${dragging ? "opacity-40" : ""}`}
    >
      <p className={`text-sm font-medium leading-snug ${p.status === "forlorad" ? "text-muted" : ""}`}>{p.name}</p>
      {contact && (contact.name || contact.email) && (
        <p className="mt-0.5 truncate text-xs text-muted">
          {contact.name || contact.email}
          {contact.title && ` · ${contact.title}`}
        </p>
      )}
      {p.next_step && !closed && (
        <p className="mt-1.5 flex items-start gap-1 text-xs text-ink-2">
          <CornerDownRight size={12} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          <span className="line-clamp-2">{p.next_step}</span>
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted">
        {p.value != null && <span className="tabular-nums text-ink-2">{formatKrShort(p.value, locale)}</span>}
        {p.follow_up_on && !closed && <FollowUpChip date={p.follow_up_on} today={today} />}
        {p.project_id && (
          <Link
            href={`/kunder/${p.project_id}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 rounded bg-leaf-100 px-1.5 py-0.5 font-medium text-leaf-900 hover:underline"
          >
            <Building2 size={11} aria-hidden />
            {tr("Kund")}
          </Link>
        )}
        <span className="ml-auto" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <AssigneeMenu people={people} value={p.owner_id} onChange={onOwner} size="md" />
        </span>
      </div>
    </article>
  );
}

/** Luckan där kortet hamnar: korten runt om makar på sig (.drop-gap i globals.css). */
function DropLine() {
  return <div className="drop-gap" aria-hidden />;
}

/** "Lägg till prospekt" längst ner i en kolumn: bara namnet, Enter sparar och fältet står kvar för nästa. */
function AddInline({ onAdd }: { onAdd: (name: string) => Promise<string | void> }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mx-2 mb-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted transition-colors hover:bg-surface hover:text-ink"
      >
        <Plus size={14} />
        {tr("Lägg till prospekt")}
      </button>
    );
  }
  return (
    <form
      className="mx-2 mb-2 rounded-lg border border-line bg-surface p-2 shadow-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || !name.trim()) return;
        startTransition(async () => {
          const err = await onAdd(name);
          if (err) return setError(err);
          setName("");
          setError(null);
        });
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (setOpen(false), setName(""))}
        onBlur={() => !name.trim() && setOpen(false)}
        placeholder={tr("Företagets namn")}
        aria-label={tr("Företagets namn")}
        className="w-full bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted"
      />
      {error && <p className="mt-1 text-xs text-alert">{error}</p>}
      <p className="mt-1 px-1 text-[11px] text-muted">{pending ? tr("Sparar…") : tr("Enter sparar · Esc avbryter")}</p>
    </form>
  );
}

/** Knappen "Nytt prospekt": skriv namnet, Enter skapar och öppnar prospektet så att resten kan fyllas i. */
function NewProspect({ onCreate }: { onCreate: (name: string) => Promise<string | void> }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex h-[34px] items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover"
      >
        <Plus size={16} />
        {tr("Nytt prospekt")}
      </button>
      {open && (
        <form
          className="absolute right-0 z-30 mt-2 w-80 rounded-xl border border-line bg-surface p-4 shadow-lg"
          onSubmit={(e) => {
            e.preventDefault();
            if (pending) return;
            startTransition(async () => {
              const err = await onCreate(name);
              if (err) return setError(err);
              setName("");
              setError(null);
              setOpen(false);
            });
          }}
        >
          <label className="block text-xs text-ink-2">
            {tr("Företag")}
            <input
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr("Företagets namn")}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
            />
          </label>
          {error && <p className="mt-2 text-xs text-alert">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
              {tr("Avbryt")}
            </button>
            <button
              type="submit"
              aria-busy={pending}
              disabled={pending || !name.trim()}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {pending ? tr("Skapar…") : tr("Lägg till")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Samma kolumner i rubrikraden och raderna, så att allt linjerar */
const COL = {
  status: "w-auto shrink-0 sm:w-36",
  value: "hidden w-24 shrink-0 text-right md:block",
  follow: "hidden w-24 shrink-0 lg:block",
  last: "hidden w-28 shrink-0 xl:block",
  owner: "w-8 shrink-0",
} as const;

function ProspectList({
  items,
  people,
  today,
  openId,
  empty,
  onOpen,
  onStatus,
  onOwner,
}: {
  items: Prospect[];
  people: Person[];
  today: string;
  openId: string | null;
  empty: string;
  onOpen: (id: string) => void;
  onStatus: (id: string, s: ProspectStatus) => void;
  onOwner: (id: string, owner: string | null) => void;
}) {
  const tr = useT();
  const locale = dateLocale(useLocale());
  const tz = useTimeZone();
  const order = new Map(PROSPECT_STATUSES.map((s, i) => [s.key, i]));
  const rows = [...items].sort((a, b) => order.get(a.status)! - order.get(b.status)! || byOrder(a, b));
  const h = "text-xs font-medium text-muted";
  if (rows.length === 0) return <p className="rounded-xl border border-line bg-surface px-5 py-10 text-center text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
      <li aria-hidden className="hidden items-center gap-4 rounded-t-xl bg-subtle/50 py-2 pl-5 pr-4 sm:flex">
        <span className={`min-w-0 flex-1 ${h}`}>{tr("Företag")}</span>
        <span className={`${COL.status} ${h}`}>{tr("Status")}</span>
        <span className={`${COL.value} ${h}`}>{tr("Värde")}</span>
        <span className={`${COL.follow} ${h}`}>{tr("Följ upp")}</span>
        <span className={`${COL.last} ${h}`}>{tr("Senaste aktivitet")}</span>
        <span className={COL.owner} />
      </li>
      {rows.map((p) => {
        const contact = p.contacts[0];
        return (
          <li key={p.id} className="last:rounded-b-xl">
            <div
              role="button"
              tabIndex={0}
              aria-label={`${p.name}. ${tr("Öppna")}`}
              onClick={() => onOpen(p.id)}
              onPointerEnter={() => void activitiesFor(p.id)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onOpen(p.id);
                }
              }}
              className={`flex cursor-pointer items-center gap-3 py-2.5 pl-4 pr-3 transition-colors hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none sm:gap-4 sm:pl-5 sm:pr-4 ${
                openId === p.id ? "bg-subtle" : ""
              }`}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={`truncate text-sm font-medium ${p.status === "forlorad" ? "text-muted" : ""}`}>{p.name}</span>
                  {p.project_id && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-leaf-100 px-1.5 py-0.5 text-[11px] font-medium text-leaf-900">
                      <Building2 size={11} aria-hidden />
                      {tr("Kund")}
                    </span>
                  )}
                </span>
                <span className="block truncate text-xs text-muted">
                  {[contact?.name || contact?.email, p.next_step && isOpen(p.status) ? `→ ${p.next_step}` : null].filter(Boolean).join(" · ") || " "}
                </span>
              </span>
              <span className={COL.status} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <StatusPicker size="sm" value={p.status} onChange={(s) => onStatus(p.id, s)} />
              </span>
              <span className={`${COL.value} text-sm tabular-nums text-ink-2`}>{p.value != null ? formatKr(p.value, locale) : ""}</span>
              <span className={`${COL.follow} text-xs`}>{p.follow_up_on && isOpen(p.status) && <FollowUpChip date={p.follow_up_on} today={today} />}</span>
              <span className={`${COL.last} text-xs text-muted`}>
                {p.last_activity_at ? formatInTz(p.last_activity_at, tz, { day: "numeric", month: "short" }, locale) : tr("Ingen än")}
              </span>
              <span className={COL.owner} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                <AssigneeMenu people={people} value={p.owner_id} onChange={(o) => onOwner(p.id, o)} size="md" />
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

