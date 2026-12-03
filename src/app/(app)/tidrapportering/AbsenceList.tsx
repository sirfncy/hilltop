"use client";

import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { cancelAbsence, decideAbsence } from "@/lib/actions/absence";
import { ABSENCE_LABEL, ABSENCE_STATUS_LABEL, type Absence } from "@/lib/absence";

const short = (iso: string) => new Date(iso + "T12:00").toLocaleDateString("sv-SE", { day: "numeric", month: "short" });
export const absenceRange = (a: Absence) => (a.start_date === a.end_date ? short(a.start_date) : `${short(a.start_date)} – ${short(a.end_date)}`);
export const absenceAmount = (a: Absence) => (a.hours_per_day == null ? "hela dagar" : `${String(a.hours_per_day).replace(".", ",")} h/dag`);

const STATUS_STYLE: Record<Absence["status"], string> = {
  pending: "bg-subtle text-ink-2",
  approved: "bg-leaf-100 text-leaf-900",
  rejected: "bg-subtle text-muted line-through",
};

/** Mina ansökningar (kommande) och – för admin/ekonomi – andras som väntar på beslut. */
export function AbsenceList({ mine, toDecide }: { mine: Absence[]; toDecide: Absence[] | null }) {
  if (!mine.length && !toDecide?.length) return null;
  return (
    <div className="mt-8 grid max-w-3xl gap-6">
      {toDecide && toDecide.length > 0 && (
        <Section title="Ledighet att besluta om" count={toDecide.length}>
          {toDecide.map((a) => (
            <DecideRow key={a.id} item={a} />
          ))}
        </Section>
      )}
      {mine.length > 0 && (
        <Section title="Mina ansökningar">
          {mine.map((a) => (
            <MineRow key={a.id} item={a} />
          ))}
        </Section>
      )}
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted">
        {title}
        {count ? <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium normal-case tracking-normal text-white">{count}</span> : null}
      </h2>
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{children}</ul>
    </section>
  );
}

function Kind({ item }: { item: Absence }) {
  return <span className="w-20 shrink-0 text-sm font-medium">{ABSENCE_LABEL[item.kind]}</span>;
}

function MineRow({ item }: { item: Absence }) {
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (gone) return null;
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${pending ? "opacity-60" : ""}`}>
      <Kind item={item} />
      <span className="text-sm">{absenceRange(item)}</span>
      <span className="text-sm text-muted">{absenceAmount(item)}</span>
      <span className="flex-1" />
      <span className={`rounded px-1.5 py-px text-[11px] font-medium ${STATUS_STYLE[item.status]}`}>{ABSENCE_STATUS_LABEL[item.status]}</span>
      {item.status === "pending" && (
        <button
          type="button"
          onClick={() =>
            startTransition(async () => {
              const res = await cancelAbsence(item.id);
              if (res.error) setError(res.error);
              else setGone(true);
            })
          }
          className="text-sm text-muted hover:text-ink"
        >
          Ta tillbaka
        </button>
      )}
      {error && <p role="alert" className="w-full text-xs text-alert">{error}</p>}
    </li>
  );
}

function DecideRow({ item }: { item: Absence }) {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const decide = (approve: boolean) =>
    startTransition(async () => {
      const res = await decideAbsence(item.id, approve);
      if (res.error) setError(res.error);
      else setDone(approve ? "Godkänd" : "Nekad");
    });

  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 ${pending ? "opacity-60" : ""}`}>
      <span className="w-36 shrink-0 truncate text-sm font-medium">{item.person ?? "Okänd"}</span>
      <Kind item={item} />
      <span className="text-sm">{absenceRange(item)}</span>
      <span className="text-sm text-muted">{absenceAmount(item)}</span>
      <span className="flex-1" />
      {done ? (
        <span className="text-sm text-muted">{done}</span>
      ) : (
        <span className="flex gap-1">
          <button
            type="button"
            onClick={() => decide(false)}
            disabled={pending}
            aria-label="Neka"
            title="Neka"
            className="rounded-md border border-line p-1 text-muted hover:bg-subtle hover:text-ink"
          >
            <X size={15} />
          </button>
          <button
            type="button"
            onClick={() => decide(true)}
            disabled={pending}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
          >
            <Check size={14} />
            Godkänn
          </button>
        </span>
      )}
      {item.note && <p className="w-full text-xs text-muted">{item.note}</p>}
      {error && <p role="alert" className="w-full text-xs text-alert">{error}</p>}
    </li>
  );
}
