"use client";

import { useRef, useState, useTransition } from "react";
import { Briefcase, Flag, Settings, Tag, X } from "lucide-react";
import { TaskSearch, matchesSearch } from "@/components/PersonFilter";
import { StatusCell } from "@/components/TaskTable";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { Segmented } from "@/components/Segmented";
import { FilterMenu } from "@/components/FilterMenu";
import { AssigneeMenu, Avatar } from "@/components/AssigneeMenu";
import { TaskPanel } from "@/components/LazyPanels";
import { PRIORITY_LABEL, PriorityIcon } from "@/components/TaskBits";
import { SlaBadge, SupportTypeChip, useNow } from "@/components/SupportBits";
import { SketchBars, SketchDonut } from "@/components/SketchCharts";
import { Notice } from "@/components/Notice";
import { useT, useLocale } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { taskAhead } from "@/lib/ahead";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import { SUPPORT_TYPES, addDaysISO, isoWeek, mondayOf, shortDuration } from "@/lib/support";
import { setSupportWeek, updateSupportSettings } from "@/lib/actions/support";
import { dateLocale } from "@/lib/i18n";
import { dateInTz } from "@/lib/timezone";
import type { SupportDashboard, SupportTicket, SupportWeek } from "@/lib/data/support";
import type { Person, Priority, StatusColumn, SupportType } from "@/lib/types";
import { safeAction } from "@/lib/safeAction";

type View = "all" | "open" | "resolved";
const DAY = 86400_000;

export function SupportDesk({
  data,
  meId,
  todayISO,
  canSchedule,
  isAdmin,
}: {
  data: SupportDashboard;
  meId: string | null;
  todayISO: string;
  canSchedule: boolean;
  isAdmin: boolean;
}) {
  const tr = useT();
  const now = useNow();
  const { cards, epics, patch, move, addEpic, error, setOpenId, panel } = useTaskCards(data.tickets, data.epics, data.staff);
  const tickets = cards as SupportTicket[];
  const [view, setView] = useState<View>("open");
  const [customer, setCustomer] = useState("");
  const [priority, setPriority] = useState("");
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);

  const filtered = tickets.filter(
    (t) =>
      matchesSearch(t, query) &&
      (!customer || t.project_id === customer) &&
      (!priority || t.priority === priority) &&
      (!type || t.support.type === type),
  );
  const priorityOptions = (["high", "medium", "low"] as Priority[]).map((p) => ({ value: p, label: tr(PRIORITY_LABEL[p]) }));
  const typeOptions = SUPPORT_TYPES.map((x) => ({ value: x.key, label: tr(x.label) }));
  const lists: Record<View, SupportTicket[]> = {
    // Det som går ut först överst: försenat, sedan minst tid kvar
    open: filtered.filter((t) => t.status !== "done").sort(bySla),
    resolved: filtered
      .filter((t) => t.status === "done")
      .sort((a, b) => (b.support.resolved_at ?? "").localeCompare(a.support.resolved_at ?? "")),
    all: [],
  };
  lists.all = [...lists.open, ...lists.resolved];
  const list = lists[view];
  const customers = [...new Map(tickets.map((t) => [t.project_id, t.project_name])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "sv"))
    .map(([value, label]) => ({ value, label }));
  const responsible = data.staff.find((p) => p.id === data.responsibleId) ?? null;

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4 pb-8">
        <div>
          <h1 className="font-display text-[28px] font-medium leading-tight tracking-tight">{tr("Support")}</h1>
          {responsible && (
            <p className="mt-1 flex items-center gap-2 text-sm text-muted">
              <Avatar name={responsible.full_name ?? responsible.email} src={responsible.avatar_url} size="md" />
              {tr("{name} har supporten", { name: responsible.full_name ?? responsible.email ?? "" })}
            </p>
          )}
        </div>
        {isAdmin && (
          <button
            ref={settingsButton}
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={tr("Inställningar för support")}
            title={tr("Inställningar")}
            className="inline-grid size-[34px] shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink"
          >
            <Settings size={16} />
          </button>
        )}
      </header>

      {error && (
        <Notice tone="error" className="mb-6">
          {error}
        </Notice>
      )}

      {/* Diagrammen överst på stor skärm, sist på mobil */}
      <div className="flex flex-col gap-10">
      <section aria-label={tr("Statistik")} className="order-last grid gap-4 md:order-none md:grid-cols-3">
        <TypeChart tickets={tickets} now={now} />
        <SlaChart tickets={tickets} now={now} />
        <IncomingChart tickets={tickets} todayISO={todayISO} />
      </section>

      {/* Ärendena i full bredd */}
      <section aria-labelledby="support-list-title">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 id="support-list-title" className="sr-only">
            {tr("Ärenden")}
          </h2>
          <TaskSearch value={query} onChange={setQuery} />
          <Segmented<View>
            label={tr("Visa")}
            value={view}
            onChange={setView}
            size="sm"
            options={[
              { value: "all", label: tr("Alla"), count: lists.all.length },
              { value: "open", label: tr("Olösta"), count: lists.open.length },
              { value: "resolved", label: tr("Lösta"), count: lists.resolved.length },
            ]}
          />
          <FilterMenu
            label={tr("Kund")}
            icon={<Briefcase size={14} className="shrink-0" />}
            allLabel={tr("Alla kunder")}
            emptyLabel={tr("Kund")}
            options={customers}
            value={customer}
            onChange={setCustomer}
            searchPlaceholder={tr("Sök kund")}
          />
          <FilterMenu
            label={tr("Prioritet")}
            icon={<Flag size={14} className="shrink-0" />}
            allLabel={tr("Alla prioriteter")}
            emptyLabel={tr("Prio")}
            options={priorityOptions}
            value={priority}
            onChange={setPriority}
          />
          <FilterMenu
            label={tr("Typ")}
            icon={<Tag size={14} className="shrink-0" />}
            allLabel={tr("Alla typer")}
            emptyLabel={tr("Typ")}
            options={typeOptions}
            value={type}
            onChange={setType}
          />
        </div>

        {list.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong px-6 py-14 text-center">
            <p className="font-medium">{view === "resolved" ? tr("Inga lösta ärenden de senaste 90 dagarna") : view === "open" ? tr("Inga olösta supportärenden") : tr("Inga supportärenden")}</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className={`${ROW} border-b border-line py-2 text-xs text-muted`} aria-hidden>
              <span />
              <span>{tr("Ärende")}</span>
              <span className="hidden lg:block">{tr("Kund")}</span>
              <span className="hidden 2xl:block">{tr("Typ")}</span>
              <span className="hidden md:block">{tr("Status")}</span>
              <span className="hidden sm:block">{view === "open" ? tr("Tid kvar") : tr("Tid")}</span>
              <span />
            </div>
            <ul className="divide-y divide-line">
              {list.map((t) => (
                <TicketRow
                  key={t.id}
                  ticket={t}
                  people={data.staff}
                  onOpen={() => setOpenId(t.id)}
                  onAssign={(assignee_id) => patch(t.id, { assignee_id })}
                  onMove={(column) => move(t.id, column)}
                />
              ))}
            </ul>
          </div>
        )}
      </section>
      </div>

      {isAdmin && settingsOpen && (
        <SupportSettingsPanel
          data={data}
          todayISO={todayISO}
          canSchedule={canSchedule}
          isAdmin={isAdmin}
          onClose={() => {
            setSettingsOpen(false);
            settingsButton.current?.focus();
          }}
        />
      )}

      {panel && (
        <TaskPanel {...panel} people={data.staff} epics={epics} meId={meId} onCreateEpic={(name, color) => addEpic(panel.card.project_id, name, color)} />
      )}
    </>
  );
}

/** Kolumnerna i ärendelistan: prio, ärende, kund, typ, status, tid kvar, ansvarig */
const ROW = "grid grid-cols-[16px_minmax(0,1fr)_28px] items-center gap-3 px-4 sm:grid-cols-[16px_minmax(0,1fr)_112px_28px] sm:gap-4 md:grid-cols-[16px_minmax(0,1fr)_104px_112px_28px] lg:grid-cols-[16px_minmax(0,1fr)_120px_104px_112px_28px] 2xl:grid-cols-[16px_minmax(0,1fr)_120px_120px_104px_112px_28px]";

/** Temats färg i olika styrkor – fast ordning per typ (färgen följer typen, aldrig storleken). */
const shade = (pct: number) => `color-mix(in oklab, var(--color-primary) ${pct}%, var(--color-surface))`;
const TYPE_COLOR: Record<SupportType, string> = {
  bugg: shade(100),
  incident: shade(78),
  atkomst: shade(58),
  andring: shade(42),
  fraga: shade(28),
  ovrigt: "var(--color-line-strong)",
};

/** Ej påbörjade först (tiden tickar), sedan påbörjade – båda efter svarstid. */
function bySla(a: SupportTicket, b: SupportTicket) {
  const key = (t: SupportTicket) => (t.status === "in_progress" || t.support.started_at ? "1" : "0") + (t.support.sla_due_at ?? "9999");
  return key(a).localeCompare(key(b));
}

/** Vit box runt varje diagram – samma utseende överallt. */
function ChartBox({ id, title, sub, children }: { id: string; title: string; sub: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col rounded-xl border border-line bg-surface p-5 text-center">
      <h2 id={id} className="text-sm font-medium">
        {title}
      </h2>
      <p className="mb-3 text-xs text-muted">{sub}</p>
      <div className="flex flex-1 flex-col justify-center">{children}</div>
    </section>
  );
}

/** Tomt läge: en handritad skiss av diagrammet med en kort rad under. */
function EmptySketch({ children, text }: { children: React.ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3">
      {children}
      <p className="text-xs text-muted">{text}</p>
    </div>
  );
}

/**
 * Ringdiagram med 2 px mellanrum mellan bitarna. Hovra på en bit så visas dess namn och andel i mitten.
 */
function Donut({
  slices,
  center,
  label,
}: {
  slices: { key: string; label: string; value: number; color: string }[];
  center: string;
  label: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const pct = (v: number) => (total ? Math.round((100 * v) / total) : 0);
  const r = 40;
  const stroke = 20;
  const c = 2 * Math.PI * r;
  const gap = slices.filter((x) => x.value > 0).length > 1 ? 2 : 0;
  const hovered = slices.find((x) => x.key === active) ?? null;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-4">
      <svg
        viewBox="0 0 120 120"
        className="size-32 shrink-0 overflow-visible"
        role="img"
        aria-label={label}
        onMouseLeave={() => setActive(null)}
      >
        <g transform="rotate(-90 60 60)">
          <circle cx="60" cy="60" r={r} fill="none" strokeWidth={stroke} className="stroke-subtle" />
          {total > 0 &&
            slices.map((x) => {
              const len = (x.value / total) * c;
              const el = (
                <circle
                  key={x.key}
                  cx="60"
                  cy="60"
                  r={r}
                  fill="none"
                  stroke={x.color}
                  strokeWidth={stroke}
                  strokeDasharray={`${Math.max(len - gap, 0.01)} ${c}`}
                  strokeDashoffset={-offset}
                  onMouseEnter={() => setActive(x.key)}
                  className="cursor-default transition-opacity"
                  style={{ opacity: active && active !== x.key ? 0.35 : 1 }}
                >
                  <title>{`${x.label}: ${x.value} (${pct(x.value)} %)`}</title>
                </circle>
              );
              offset += len;
              return el;
            })}
        </g>
        {hovered ? (
          <>
            <text x="60" y="56" textAnchor="middle" dominantBaseline="central" className="pointer-events-none fill-ink font-display text-[13px] font-medium tabular-nums">
              {pct(hovered.value)} %
            </text>
            <text x="60" y="69" textAnchor="middle" dominantBaseline="central" className="pointer-events-none fill-muted text-[6px]">
              {hovered.label} · {hovered.value}
            </text>
          </>
        ) : (
          <text x="60" y="60" textAnchor="middle" dominantBaseline="central" className="pointer-events-none fill-ink font-display text-[13px] font-medium tabular-nums">
            {center}
          </text>
        )}
      </svg>
    </div>
  );
}

/** Andel per typ de senaste 90 dagarna. */
function TypeChart({ tickets, now }: { tickets: SupportTicket[]; now: number }) {
  const tr = useT();
  const recent = tickets.filter((t) => Date.parse(t.created_at) >= now - 90 * DAY);
  const slices = SUPPORT_TYPES.map((type) => ({
    key: type.key,
    label: tr(type.label),
    value: recent.filter((t) => t.support.type === type.key).length,
    color: TYPE_COLOR[type.key],
  })).filter((x) => x.value > 0);
  return (
    <ChartBox id="support-types-title" title={tr("Typ av ärenden")} sub={tr("Senaste 90 dagarna")}>
      {recent.length === 0 ? (
        <EmptySketch text={tr("Inga ärenden än.")}>
          <SketchDonut parts={[0.38, 0.27, 0.2, 0.15]} seed={3} />
        </EmptySketch>
      ) : (
        <Donut slices={slices} center={String(recent.length)} label={slices.map((x) => `${x.label} ${x.value}`).join(", ")} />
      )}
    </ChartBox>
  );
}

/** Hur många ärenden som påbörjades inom svarstiden, senaste 30 dagarna. */
function SlaChart({ tickets, now }: { tickets: SupportTicket[]; now: number }) {
  const tr = useT();
  const resolved = tickets.filter(
    (t) => t.support.started_at && t.support.sla_due_at && Date.parse(t.support.started_at) >= now - 30 * DAY,
  );
  const within = resolved.filter((t) => Date.parse(t.support.started_at!) <= Date.parse(t.support.sla_due_at!)).length;
  const slices = [
    { key: "ok", label: tr("Inom tid"), value: within, color: "var(--color-primary)" },
    { key: "late", label: tr("Över tid"), value: resolved.length - within, color: "var(--color-alert)" },
  ];
  return (
    <ChartBox
      id="support-sla-chart-title"
      title={tr("Påbörjade i tid")}
      sub={tr("Senaste 30 dagarna")}
    >
      {resolved.length === 0 ? (
        <EmptySketch text={tr("Inga påbörjade ärenden än.")}>
          <SketchDonut parts={[0.8, 0.2]} seed={11} />
        </EmptySketch>
      ) : (
        <Donut slices={slices} center={`${Math.round((100 * within) / resolved.length)} %`} label={slices.map((x) => `${x.label} ${x.value}`).join(", ")} />
      )}
    </ChartBox>
  );
}

function TicketRow({
  ticket: t,
  people,
  onOpen,
  onAssign,
  onMove,
}: {
  ticket: SupportTicket;
  people: Person[];
  onOpen: () => void;
  onAssign: (id: string | null) => void;
  onMove: (column: StatusColumn) => void;
}) {
  return (
    <li {...taskAhead.hover(t.id)} className={`${ROW} group relative py-3 transition-colors hover:bg-subtle`}>
      <PriorityIcon priority={t.priority} />
      <button type="button" onClick={onOpen} className="min-w-0 text-left text-sm after:absolute after:inset-0 md:truncate">
        {t.key && <span className="block text-xs text-muted md:mr-2 md:inline md:text-sm">{t.key}</span>}
        <span className="line-clamp-2 break-words font-medium md:inline">{t.title}</span>
        {/* Mobil: tiden står under titeln i stället för i en egen kolumn */}
        <span className="mt-1.5 block sm:hidden">
          <SlaBadge support={t.support} status={t.status} createdAt={t.created_at} />
        </span>
      </button>
      <span className="hidden truncate text-sm text-ink-2 lg:block">{t.project_name}</span>
      <span className="hidden 2xl:block">
        <SupportTypeChip type={t.support.type} />
      </span>
      <span className="relative z-10 hidden focus-within:z-30 md:block">
        <StatusCell card={t} onMove={onMove} />
      </span>
      <span className="hidden sm:block">
        <SlaBadge support={t.support} status={t.status} createdAt={t.created_at} />
      </span>
      <span className="relative z-10 focus-within:z-30">
        <AssigneeMenu people={people} value={t.assignee_id} onChange={onAssign} size="md" />
      </span>
    </li>
  );
}

/** Inkomna ärenden per vecka, senaste 4 veckorna. */
function IncomingChart({ tickets, todayISO }: { tickets: SupportTicket[]; todayISO: string }) {
  const tr = useT();
  const tz = useTimeZone();
  const thisMonday = mondayOf(todayISO);
  const weeks = Array.from({ length: 4 }, (_, i) => addDaysISO(thisMonday, (i - 3) * 7));
  const dayOf = (iso: string) => dateInTz(iso, tz);
  const counts = weeks.map((w) => {
    const end = addDaysISO(w, 7);
    return tickets.filter((t) => {
      const d = dayOf(t.created_at);
      return d >= w && d < end;
    }).length;
  });
  const max = Math.max(1, ...counts);
  return (
    <ChartBox id="support-incoming-title" title={tr("Inkomna per vecka")} sub={tr("Senaste 4 veckorna")}>
      {counts.every((n) => n === 0) ? (
        <EmptySketch text={tr("Inga ärenden än.")}>
          <SketchBars heights={[0.35, 0.6, 0.45, 0.8]} />
        </EmptySketch>
      ) : (
        <>
          <div className="flex h-24 items-end gap-3" role="img" aria-label={weeks.map((w, i) => `${tr("v. {n}", { n: isoWeek(w) })}: ${counts[i]}`).join(", ")}>
            {weeks.map((w, i) => (
              <div key={w} className="group relative flex h-full flex-1 flex-col items-center justify-end" title={`${tr("v. {n}", { n: isoWeek(w) })}: ${counts[i]}`}>
                {counts[i] > 0 && <span className="mb-1 text-[10px] tabular-nums text-muted opacity-0 transition-opacity group-hover:opacity-100">{counts[i]}</span>}
                <div
                  className={`w-full rounded-t-[4px] ${i === weeks.length - 1 ? "bg-primary" : "bg-primary-200 group-hover:bg-primary/60"}`}
                  style={{ height: counts[i] ? `${Math.max(6, (85 * counts[i]) / max)}%` : "2px" }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-3 text-[10px] text-muted">
            {weeks.map((w) => (
              <span key={w} className="flex-1 text-center tabular-nums">
                {isoWeek(w)}
              </span>
            ))}
          </div>
        </>
      )}
    </ChartBox>
  );
}

type SettingsTab = "schedule" | "sla";

/** Sidopanel med flikar: vem som har supporten per vecka, och svarstider. */
function SupportSettingsPanel({
  data,
  todayISO,
  canSchedule,
  isAdmin,
  onClose: onCloseProp,
}: {
  data: SupportDashboard;
  todayISO: string;
  canSchedule: boolean;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [tab, setTab] = useState<SettingsTab>("schedule");
  const [settings, setSettings] = useState(data.settings);
  const tabs: { key: SettingsTab; label: string }[] = [
    { key: "schedule", label: tr("Ansvarig") },
    { key: "sla", label: tr("Svarstider") },
  ];
  return (
    <Slideover onClose={onClose} closing={closing} label={tr("Inställningar för support")} width={480}>
      <header className="border-b border-line px-6 pt-3">
        <div className="flex items-center gap-2">
          <Settings size={16} className="text-muted" />
          <h2 className="font-medium">{tr("Inställningar")}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <div role="tablist" aria-label={tr("Inställningar")} className="mt-3 flex gap-6">
          {tabs.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={x.key === tab}
              onClick={() => setTab(x.key)}
              className={`-mb-px inline-flex items-center gap-1.5 rounded-none border-b-[3px] pb-2.5 text-sm transition-colors ${
                x.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </header>
      <div role="tabpanel" className="flex-1 overflow-y-auto px-6 py-6">
        {tab === "schedule" ? (
          <Schedule
            weeks={data.weeks}
            staff={data.staff}
            todayISO={todayISO}
            canEdit={canSchedule}
            settings={settings}
            onSettings={setSettings}
            canEditFallback
          />
        ) : (
          <SlaSettings settings={settings} onSettings={setSettings} canEdit={isAdmin} />
        )}
      </div>
    </Slideover>
  );
}

function Schedule({
  weeks,
  staff,
  todayISO,
  canEdit,
  settings,
  onSettings,
  canEditFallback,
}: {
  weeks: SupportWeek[];
  staff: Person[];
  todayISO: string;
  canEdit: boolean;
  settings: SupportDashboard["settings"];
  onSettings: (s: SupportDashboard["settings"]) => void;
  canEditFallback: boolean;
}) {
  const tr = useT();
  const locale = useLocale();
  const [local, setLocal] = useState(() => new Map(weeks.map((w) => [w.week_start, w.user_id])));
  const [err, setErr] = useState<string | null>(null);
  const [, start] = useTransition();
  const thisMonday = mondayOf(todayISO);
  const list = Array.from({ length: 8 }, (_, i) => addDaysISO(thisMonday, i * 7));
  // Reserven är alltid en person: vald, annars den översta i listan (samma regel som i databasen)
  const fallback = staff.find((p) => p.id === settings.fallback_user_id) ?? staff[0] ?? null;
  const reserveLabel = tr("Reserv – {name}", { name: fallback?.full_name ?? fallback?.email ?? "" });

  function changeFallback(id: string) {
    const before = settings;
    const next = { ...settings, fallback_user_id: id || null };
    onSettings(next);
    start(async () => {
      const res = await safeAction(updateSupportSettings({ fallback_user_id: next.fallback_user_id }));
      if (res.error) {
        setErr(res.error);
        onSettings(before);
      } else setErr(null);
    });
  }
  const range = (monday: string) => {
    const fmt = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short", timeZone: "UTC" });
    return `${fmt(monday)} – ${fmt(addDaysISO(monday, 6))}`;
  };

  function change(week: string, userId: string) {
    const before = local.get(week);
    setLocal((m) => {
      const next = new Map(m);
      if (userId) next.set(week, userId);
      else next.delete(week);
      return next;
    });
    start(async () => {
      const res = await safeAction(setSupportWeek(week, userId || null));
      if (res.error) {
        setErr(res.error);
        setLocal((m) => {
          const next = new Map(m);
          if (before) next.set(week, before);
          else next.delete(week);
          return next;
        });
      } else setErr(null);
    });
  }

  return (
    <section aria-label={tr("Ansvarig")} className="space-y-6">
      {err && <p className="mb-2 text-xs text-sla-late-fg">{err}</p>}
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {list.map((week) => {
          const userId = local.get(week) ?? "";
          const person = staff.find((p) => p.id === userId);
          const current = week === thisMonday;
          return (
            <li key={week} className="flex items-center gap-3 px-3.5 py-2.5">
              <div className="w-24 shrink-0">
                <p className="text-sm">
                  {tr("v. {n}", { n: isoWeek(week) })}
                  {current && <span className="ml-1.5 rounded bg-primary-soft px-1 py-px text-[10px] font-medium text-primary">{tr("Nu")}</span>}
                </p>
                <p className="text-[11px] text-muted">{range(week)}</p>
              </div>
              {canEdit ? (
                <select
                  value={userId}
                  onChange={(e) => change(week, e.target.value)}
                  aria-label={tr("Ansvarig vecka {n}", { n: isoWeek(week) })}
                  className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-sm text-ink outline-none focus:border-primary"
                >
                  <option value="">{reserveLabel}</option>
                  {staff.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name ?? p.email}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="flex min-w-0 flex-1 items-center gap-2 truncate text-sm">
                  {person && <Avatar name={person.full_name ?? person.email} src={person.avatar_url} />}
                  {person ? (person.full_name ?? person.email) : reserveLabel}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">{tr("Reserv")}</span>
        {canEditFallback ? (
          <select
            value={fallback?.id ?? ""}
            onChange={(e) => changeFallback(e.target.value)}
            className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm outline-none focus:border-primary"
          >
            {staff.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name ?? p.email}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-ink-2">{fallback?.full_name ?? fallback?.email}</span>
        )}
      </label>
    </section>
  );
}

/** Svarstid (tid tills ärendet påbörjas) per prioritet (admin ändrar). Sparas direkt när fältet lämnas – som övriga inställningar. */
function SlaSettings({
  settings,
  onSettings,
  canEdit,
}: {
  settings: SupportDashboard["settings"];
  onSettings: (s: SupportDashboard["settings"]) => void;
  canEdit: boolean;
}) {
  const tr = useT();
  const [hours, setHours] = useState<Record<Priority, string>>({
    high: String(settings.sla_hours.high),
    medium: String(settings.sla_hours.medium),
    low: String(settings.sla_hours.low),
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const rows: { key: Priority; label: string }[] = [
    { key: "high", label: tr("Hög") },
    { key: "medium", label: tr("Normal") },
    { key: "low", label: tr("Låg") },
  ];

  // Senast skickade svarstider: två snabba ändringar i rad får inte skriva över varandra
  const latest = useRef(settings.sla_hours);

  function save(key: Priority) {
    const value = Number(hours[key]);
    const before = latest.current[key];
    if (value === before) return;
    const sla = { ...latest.current, [key]: value };
    latest.current = sla;
    start(async () => {
      // Bara svarstiderna skickas – inte reservpersonen, som kan ha ändrats under tiden
      const res = await safeAction(updateSupportSettings({ sla_hours: sla }));
      if (res.error) {
        latest.current = { ...latest.current, [key]: before };
        setMsg({ ok: false, text: res.error });
        setHours((h) => ({ ...h, [key]: String(before) }));
      } else {
        onSettings({ ...settings, sla_hours: latest.current });
        setMsg({ ok: true, text: tr("Sparat") });
      }
    });
  }

  return (
    <section aria-label={tr("Svarstider")}>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {rows.map((r) => (
          <li key={r.key}>
            <label className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <PriorityIcon priority={r.key} />
              <span className="flex-1">{r.label}</span>
              {canEdit ? (
                <span className="inline-flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    step={1}
                    value={hours[r.key]}
                    onChange={(e) => setHours((h) => ({ ...h, [r.key]: e.target.value }))}
                    onBlur={() => save(r.key)}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    className="h-8 w-16 rounded-md border border-line bg-surface px-2 text-right text-sm tabular-nums outline-none focus:border-primary"
                  />
                  <span className="w-3 text-muted">{tr("h")}</span>
                </span>
              ) : (
                <span className="tabular-nums text-ink-2">{shortDuration(settings.sla_hours[r.key] * 3600_000)}</span>
              )}
            </label>
          </li>
        ))}
      </ul>
      {(pending || msg) && (
        <p className={`mt-2 text-right text-xs ${msg && !msg.ok && !pending ? "text-alert" : "text-muted"}`}>
          {pending ? tr("Sparar…") : msg?.text}
        </p>
      )}
    </section>
  );
}
