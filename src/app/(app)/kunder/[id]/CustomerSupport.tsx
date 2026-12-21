"use client";

import { useState } from "react";
import { Inbox, LifeBuoy, MessageSquare, Plus } from "lucide-react";
import { TaskPanel } from "@/components/LazyPanels";
import { SupportForm } from "@/components/SupportForm";
import { SupportTypeChip } from "@/components/SupportBits";
import { Avatar } from "@/components/AssigneeMenu";
import { Notice } from "@/components/Notice";
import { useLocale, useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import { customerStatus } from "@/lib/support";
import { formatInTz } from "@/lib/timezone";
import { dateLocale } from "@/lib/i18n";
import type { SupportSettings, SupportTicket } from "@/lib/data/support";
import type { Epic, Person } from "@/lib/types";

/** Samma tomma lista varje gång (en ny [] vid varje rendering får listan att laddas om i en loop) */
const NO_EPICS: Epic[] = [];

/**
 * Kundens supportsida: skicka in ett nytt ärende och följ de som finns.
 * Ett klick öppnar ärendet med kommentarerna – samma panel som teamet använder.
 */
export function CustomerSupport({
  projectId,
  tickets: serverTickets,
  settings,
  people,
  meId,
  initialOpenId = null,
}: {
  projectId: string;
  tickets: SupportTicket[];
  settings: SupportSettings;
  people: Person[];
  meId: string | null;
  initialOpenId?: string | null;
}) {
  const tr = useT();
  const initial = serverTickets.find((t) => t.id === initialOpenId) ?? null;
  const { cards, epics, error, setOpenId, panel } = useTaskCards(serverTickets, NO_EPICS, people, initial ? { ...initial, project_id: initial.project_id } : null);
  const tickets = cards as SupportTicket[];
  const [creating, setCreating] = useState(false);
  const open = tickets.filter((t) => t.status !== "done");
  const resolved = tickets.filter((t) => t.status === "done");

  return (
    <>
      {/* Överst: vad supporten är och knappen, centrerat i en box med en livboj som svävar och snurrar långsamt */}
      <section className="mb-10 rounded-2xl border border-line bg-surface px-6 py-10 text-center sm:py-12">
        <div className="relative mx-auto mb-5 grid size-16 place-items-center motion-safe:animate-[float-soft_4s_ease-in-out_infinite]">
          <span className="absolute inset-0 rounded-full bg-primary-soft motion-safe:animate-[ring-out_2.8s_ease-out_infinite]" aria-hidden />
          <span className="relative grid size-16 place-items-center rounded-full bg-primary-soft text-primary">
            <LifeBuoy size={30} strokeWidth={1.6} className="motion-safe:animate-[spin_12s_linear_infinite]" aria-hidden />
          </span>
        </div>
        <h2 className="font-display text-2xl font-medium tracking-tight">{tr("Support")}</h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-2">
          {tr("Något som inte fungerar, en fråga eller en liten ändring? Skicka ett ärende så får du mejl när vi har tagit emot det, börjat och löst det.")}
        </p>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="mt-6 inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-on-primary hover:bg-primary-hover"
        >
          <Plus size={16} aria-hidden />
          {tr("Nytt supportärende")}
        </button>
      </section>

      {error && (
        <Notice tone="error" className="mb-6">
          {error}
        </Notice>
      )}

      {tickets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong px-6 py-16 text-center">
          <Inbox size={28} className="mx-auto mb-3 text-muted" aria-hidden />
          <p className="font-medium">{tr("Inga ärenden än")}</p>
          <p className="mt-1 text-sm text-muted">{tr("När du skickar ett ärende ser du det här, med status och svar från oss.")}</p>
        </div>
      ) : (
        <div className="space-y-10">
          {open.length > 0 && (
            <TicketList title={tr("Pågående")} tickets={open} onOpen={setOpenId} />
          )}
          {resolved.length > 0 && (
            <TicketList title={tr("Lösta")} tickets={resolved} onOpen={setOpenId} />
          )}
        </div>
      )}

      {creating && (
        <SupportForm projectId={projectId} slaHours={settings.sla_hours} onClose={() => setCreating(false)} />
      )}
      {panel && <TaskPanel {...panel} people={people} epics={epics} meId={meId} canLogTime={false} supportEditable={false} onCreateEpic={async () => null} />}
    </>
  );
}

function TicketList({ title, tickets, onOpen }: { title: string; tickets: SupportTicket[]; onOpen: (id: string) => void }) {
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-2 px-1 text-sm font-medium text-ink-2">
        {title}
        <span className="rounded-full bg-subtle px-1.5 py-px text-[11px] font-medium tabular-nums text-muted">{tickets.length}</span>
      </h3>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {tickets.map((t) => (
          <Row key={t.id} ticket={t} onOpen={() => onOpen(t.id)} />
        ))}
      </ul>
    </section>
  );
}

function Row({ ticket: t, onOpen }: { ticket: SupportTicket; onOpen: () => void }) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = useLocale();
  const when = (iso: string, withTime = false) =>
    formatInTz(iso, tz, withTime ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }, dateLocale(locale));
  const status = customerStatus(t.status);
  const tone =
    t.status === "done" ? "bg-sla-ok-bg text-sla-ok-fg" : t.status === "in_progress" ? "bg-primary-soft text-primary" : "bg-subtle text-ink-2";
  const waiting = t.status !== "done" && t.status !== "in_progress" && !t.support.started_at && t.support.sla_due_at;

  return (
    <li className="relative flex items-center gap-3.5 px-5 py-4 transition-colors hover:bg-subtle">
      {/* Den som skickade in ärendet */}
      <span title={t.support.reporter_name ?? undefined}>
        <Avatar name={t.support.reporter_name} src={t.support.reporter_avatar} size="md" />
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          className={`block w-full truncate text-left text-sm font-medium after:absolute after:inset-0 ${t.status === "done" ? "text-muted line-through decoration-muted" : ""}`}
        >
          {t.key && <span data-task-peek={t.key} className="mr-2 font-normal text-muted">{t.key}</span>}
          {t.title}
        </button>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          {t.support.reporter_name && <span className="text-ink-2">{t.support.reporter_name}</span>}
          {t.support.reporter_name && <span aria-hidden>·</span>}
          {t.key && <span data-task-peek={t.key} className="tabular-nums">{t.key}</span>}
          {t.key && <span aria-hidden>·</span>}
          <SupportTypeChip type={t.support.type} className="text-xs" />
          <span aria-hidden>·</span>
          <span>{tr("Skickat {date}", { date: when(t.created_at) })}</span>
          {waiting && (
            <>
              <span aria-hidden>·</span>
              <span>{tr("Påbörjas senast {date}", { date: when(t.support.sla_due_at!, true) })}</span>
            </>
          )}
        </p>
      </div>
      <span className="relative z-10 flex shrink-0 items-center gap-3">
        {t.comment_count ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted" title={tr("Kommentarer")}>
            <MessageSquare size={13} aria-hidden />
            {t.comment_count}
          </span>
        ) : null}
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}>{tr(status)}</span>
      </span>
    </li>
  );
}
