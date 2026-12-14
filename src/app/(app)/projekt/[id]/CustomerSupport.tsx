"use client";

import { useState } from "react";
import { LifeBuoy, MessageSquare, Plus } from "lucide-react";
import { TaskPanel } from "@/components/TaskPanel";
import { SupportForm } from "@/components/SupportForm";
import { StarPicker, Stars, SupportTypeChip } from "@/components/SupportBits";
import { Notice } from "@/components/Notice";
import { useLocale, useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { useTaskCards } from "@/lib/hooks/useTaskCards";
import { rateSupportTicket } from "@/lib/actions/support";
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
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="font-display text-xl font-medium tracking-tight">{tr("Support")}</h2>
          <p className="mt-1 text-sm text-ink-2">
            {tr("Något som inte fungerar, en fråga eller en liten ändring? Skicka ett ärende så får du mejl när vi har tagit emot det, börjat och löst det.")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover"
        >
          <Plus size={16} aria-hidden />
          {tr("Nytt supportärende")}
        </button>
      </header>

      {error && (
        <Notice tone="error" className="mb-6">
          {error}
        </Notice>
      )}

      {tickets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong px-6 py-16 text-center">
          <LifeBuoy size={28} className="mx-auto mb-3 text-muted" aria-hidden />
          <p className="font-medium">{tr("Inga ärenden än")}</p>
          <p className="mt-1 text-sm text-muted">{tr("När du skickar ett ärende ser du det här, med status och svar från oss.")}</p>
        </div>
      ) : (
        <div className="space-y-10">
          {open.length > 0 && (
            <TicketList title={tr("Pågående")} tickets={open} meId={meId} onOpen={setOpenId} />
          )}
          {resolved.length > 0 && (
            <TicketList title={tr("Lösta")} tickets={resolved} meId={meId} onOpen={setOpenId} />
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

function TicketList({ title, tickets, meId, onOpen }: { title: string; tickets: SupportTicket[]; meId: string | null; onOpen: (id: string) => void }) {
  return (
    <section>
      <h3 className="mb-3 text-sm font-medium text-ink-2">
        {title} <span className="text-xs text-muted">{tickets.length}</span>
      </h3>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {tickets.map((t) => (
          <Row key={t.id} ticket={t} meId={meId} onOpen={() => onOpen(t.id)} />
        ))}
      </ul>
    </section>
  );
}

function Row({ ticket: t, meId, onOpen }: { ticket: SupportTicket; meId: string | null; onOpen: () => void }) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = useLocale();
  const [rating, setRating] = useState(t.support.csat ?? 0);
  const [rated, setRated] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const when = (iso: string, withTime = false) =>
    formatInTz(iso, tz, withTime ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }, dateLocale(locale));
  const status = customerStatus(t.status);
  const tone =
    t.status === "done" ? "bg-sla-ok-bg text-sla-ok-fg" : t.status === "in_progress" ? "bg-primary-soft text-primary" : "bg-subtle text-ink-2";
  const canRate = t.status === "done" && t.support.csat == null && !rated && (!t.support.reporter_id || t.support.reporter_id === meId);

  return (
    <li className="relative px-4 py-3.5 transition-colors hover:bg-subtle">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onOpen} className="block w-full truncate text-left text-sm font-medium after:absolute after:inset-0">
            {t.key && <span className="mr-2 font-normal text-muted">{t.key}</span>}
            {t.title}
          </button>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
            <SupportTypeChip type={t.support.type} className="text-xs" />
            <span aria-hidden>·</span>
            <span>{tr("Skickat {date}", { date: when(t.created_at) })}</span>
            {t.support.reporter_name && (
              <>
                <span aria-hidden>·</span>
                <span>{t.support.reporter_name}</span>
              </>
            )}
            {t.status !== "done" && t.status !== "in_progress" && !t.support.started_at && t.support.sla_due_at && (
              <>
                <span aria-hidden>·</span>
                <span>{tr("Påbörjas senast {date}", { date: when(t.support.sla_due_at, true) })}</span>
              </>
            )}
            {t.comment_count ? (
              <span className="inline-flex items-center gap-1">
                <MessageSquare size={11} aria-hidden />
                {t.comment_count}
              </span>
            ) : null}
          </p>
        </div>
        <span className="relative z-10 flex shrink-0 items-center gap-3">
          {t.status === "done" && (t.support.csat != null || rated) && <Stars value={rating} size={12} />}
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${tone}`}>{tr(status)}</span>
        </span>
      </div>
      {canRate && (
        <div className="relative z-10 mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-subtle px-3 py-2">
          <span className="text-sm text-ink-2">{tr("Hur nöjd är du med hjälpen?")}</span>
          <StarPicker
            value={rating}
            onChange={async (n) => {
              setRating(n);
              const res = await rateSupportTicket(t.id, n);
              if (res.error) setErr(res.error);
              else {
                setErr(null);
                setRated(true);
              }
            }}
          />
          {err && <span className="text-xs text-sla-late-fg">{err}</span>}
        </div>
      )}
      {rated && <p className="relative z-10 mt-2 text-xs text-muted">{tr("Tack för ditt betyg!")}</p>}
    </li>
  );
}
