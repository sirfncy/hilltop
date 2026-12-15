"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ArrowRight, ChevronDown, FileText, Settings } from "lucide-react";
import { useLocale, useT } from "@/components/LocaleProvider";
import { ProjectIcon } from "@/components/ProjectIcon";
import { Avatar } from "@/components/AssigneeMenu";
import { Notice } from "@/components/Notice";
import { DatePicker } from "@/components/DatePicker";
import { Spinner } from "@/components/Spinner";
import { dateLocale } from "@/lib/i18n";
import { formatHoursBilling, formatMoney, type BillingCustomer } from "@/lib/billing";
import { createInvoices, setBillingStart } from "@/lib/actions/billing";
import { BillingSettingsPanel, Chip } from "./BillingBits";

/**
 * Steg 1 – Underlag. Kunder med godkänd, debiterbar tid t.o.m. periodens slut. Bocka i kunderna och skapa
 * ett utkast per kund. Varningar (timpris, Fortnox-nummer, tidsförslag som inte är godkända) syns direkt.
 */
export function ReadyList({
  customers,
  month,
  periodEnd,
  billingStart,
  isAdmin,
  todayISO,
  reviewHref,
  fortnoxConnected = false,
}: {
  customers: BillingCustomer[];
  month: string;
  periodEnd: string;
  billingStart: string;
  isAdmin: boolean;
  todayISO: string;
  reviewHref: string;
  fortnoxConnected?: boolean;
}) {
  const tr = useT();
  const locale = useLocale();
  const router = useRouter();
  const loc = dateLocale(locale);
  const fmtDate = (iso: string, year = false) => new Date(`${iso}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });

  const ready = customers.filter((c) => !c.draft_id && c.ready_hours > 0);
  const withDraft = customers.filter((c) => c.draft_id);
  const nothing = customers.filter((c) => !c.draft_id && c.ready_hours === 0);

  const [selected, setSelected] = useState<Set<string>>(() => new Set(ready.map((c) => c.project_id)));
  // Kunder som försvunnit ur listan (t.ex. fått ett utkast) räknas inte som valda
  const chosen = useMemo(() => ready.filter((c) => selected.has(c.project_id)), [ready, selected]);
  const [settingsFor, setSettingsFor] = useState<BillingCustomer | null>(null);
  const [showNothing, setShowNothing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allOn = ready.length > 0 && chosen.length === ready.length;

  const create = () =>
    startTransition(async () => {
      setError(null);
      const res = await createInvoices(chosen.map((c) => c.project_id), month);
      if (res.error) {
        setError(res.error);
        return;
      }
      router.push(res.ids?.length === 1 ? `/fakturering/${res.ids[0]}` : reviewHref);
    });

  return (
    <div className="space-y-6">
      <PeriodInfo periodEnd={periodEnd} billingStart={billingStart} isAdmin={isAdmin} todayISO={todayISO} fmtDate={fmtDate} />

      {error && <Notice tone="error">{error}</Notice>}

      {ready.length === 0 && withDraft.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface px-6 py-14 text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-subtle text-muted">
            <FileText size={22} aria-hidden />
          </span>
          {periodEnd < billingStart ? (
            // Månaden ligger före faktureringsstarten – den tiden fakturerades i Severa
            <>
              <div>
                <p className="text-sm font-medium">{tr("Perioden ligger före faktureringsstarten")}</p>
                <p className="mt-1 text-sm text-muted">
                  {tr("Hilltop fakturerar tid från {date}. Tidigare tid fakturerades i Severa.", { date: fmtDate(billingStart, true) })}
                </p>
              </div>
              <Link href={`/fakturering?manad=${billingStart.slice(0, 7)}`} className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                {tr("Gå till första faktureringsmånaden")}
                <ArrowRight size={14} aria-hidden />
              </Link>
            </>
          ) : (
            <div>
              <p className="text-sm font-medium">{tr("Inget att fakturera för perioden")}</p>
              <p className="mt-1 text-sm text-muted">{tr("All debiterbar tid t.o.m. {date} ligger redan på en faktura.", { date: fmtDate(periodEnd, true) })}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="w-12 py-3 pl-4 pr-0 sm:pl-5">
                  {ready.length > 0 && (
                    <input
                      type="checkbox"
                      aria-label={tr("Välj alla")}
                      checked={allOn}
                      onChange={() => setSelected(allOn ? new Set() : new Set(ready.map((c) => c.project_id)))}
                      className="size-4 accent-[var(--color-primary)]"
                    />
                  )}
                </th>
                <th scope="col" className="px-3 py-3 font-medium">{tr("Kund")}</th>
                <th scope="col" className="hidden px-3 py-3 font-medium md:table-cell">{tr("Projektledare")}</th>
                <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">{tr("Att kontrollera")}</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">{tr("Tid")}</th>
                <th scope="col" className="px-3 py-3 text-right font-medium">{tr("Belopp")}</th>
                <th scope="col" className="w-12 py-3 pl-0 pr-3 sm:pr-4">
                  <span className="sr-only">{tr("Åtgärder")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {ready.map((c) => (
                <CustomerRow key={c.project_id} c={c} checked={selected.has(c.project_id)} onToggle={() => toggle(c.project_id)} onSettings={() => setSettingsFor(c)} fmtDate={fmtDate} month={month} />
              ))}
              {withDraft.map((c) => (
                <CustomerRow key={c.project_id} c={c} onSettings={() => setSettingsFor(c)} fmtDate={fmtDate} month={month} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nothing.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowNothing((v) => !v)}
            aria-expanded={showNothing}
            className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-sm text-muted hover:text-ink"
          >
            <ChevronDown size={14} className={`transition-transform ${showNothing ? "" : "-rotate-90"}`} />
            {tr("Inget att fakturera ({n})", { n: nothing.length })}
          </button>
          {showNothing && (
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-surface">
              {nothing.map((c) => (
                <li key={c.project_id} className="flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5">
                  <ProjectIcon name={c.name} src={c.icon_url} />
                  <span className="min-w-0 flex-1 truncate text-ink-2">{c.name}</span>
                  {c.held_hours > 0 && <Chip>{tr("{h} pausad", { h: formatHoursBilling(c.held_hours, locale) })}</Chip>}
                  {c.pending_hours > 0 && <Chip tone="warning">{tr("{h} ej godkända tidsförslag", { h: formatHoursBilling(c.pending_hours, locale) })}</Chip>}
                  <SettingsButton onClick={() => setSettingsFor(c)} name={c.name} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {ready.length > 0 && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow-float)] sm:px-5">
          <p className="text-sm text-ink-2">
            {chosen.length === 0
              ? tr("Välj de kunder som ska faktureras")
              : tr("{n} valda · {amount}", {
                  n: chosen.length,
                  amount: formatMoney(
                    chosen.reduce((s, c) => s + c.ready_amount, 0),
                    locale,
                  ),
                })}
          </p>
          <button
            type="button"
            onClick={create}
            disabled={!chosen.length || pending}
            className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {pending ? <Spinner size={14} /> : null}
            {chosen.length === 1 ? tr("Skapa utkast") : tr("Skapa {n} utkast", { n: chosen.length })}
            {!pending && <ArrowRight size={15} />}
          </button>
        </div>
      )}

      {settingsFor && (
        <BillingSettingsPanel projectId={settingsFor.project_id} name={settingsFor.name} settings={settingsFor.settings} draftId={settingsFor.draft_id} fortnoxConnected={fortnoxConnected} onClose={() => setSettingsFor(null)} />
      )}
    </div>
  );
}

function CustomerRow({
  c,
  checked,
  onToggle,
  onSettings,
  fmtDate,
  month,
}: {
  c: BillingCustomer;
  checked?: boolean;
  onToggle?: () => void;
  onSettings: () => void;
  fmtDate: (iso: string, year?: boolean) => string;
  month: string;
}) {
  const tr = useT();
  const locale = useLocale();
  const chips = <Issues c={c} fmtDate={fmtDate} month={month} />;
  return (
    <tr className={`border-b border-line last:border-0 ${c.draft_id ? "bg-subtle/50" : ""}`}>
      <td className="w-12 py-3 pl-4 pr-0 align-top sm:pl-5">
        {onToggle && (
          <input type="checkbox" checked={checked} onChange={onToggle} aria-label={tr("Fakturera {name}", { name: c.name })} className="mt-1.5 size-4 accent-[var(--color-primary)]" />
        )}
      </td>
      <td className="px-3 py-3 align-top">
        <div className="flex items-center gap-2.5">
          <ProjectIcon name={c.name} src={c.icon_url} />
          <div className="min-w-0">
            <p className="truncate font-medium">{c.name}</p>
            {c.draft_id ? (
              <Link href={`/fakturering/${c.draft_id}`} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                {tr("Har ett utkast – granska")}
                <ArrowRight size={12} />
              </Link>
            ) : (
              c.code && <p className="text-xs text-muted">{c.code}</p>
            )}
          </div>
        </div>
        {/* I mobil och mellanstora skärmar ligger varningarna under namnet */}
        <div className="mt-2 flex flex-wrap gap-1.5 lg:hidden">{chips}</div>
      </td>
      <td className="hidden px-3 py-3 align-top md:table-cell">
        {c.manager ? (
          <span className="mt-1 inline-flex items-center gap-2 text-ink-2">
            <Avatar name={c.manager.name} src={c.manager.avatar_url} />
            <span className="truncate">{c.manager.name}</span>
          </span>
        ) : (
          <span className="mt-1 inline-block text-muted">{tr("Ingen projektledare")}</span>
        )}
      </td>
      <td className="hidden px-3 py-3 align-top lg:table-cell">
        <div className="mt-0.5 flex flex-wrap gap-1.5">{chips}</div>
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-right align-top tabular-nums">
        <span className="mt-1 inline-block">{c.draft_id ? "–" : formatHoursBilling(c.ready_hours, locale)}</span>
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-right align-top font-medium tabular-nums">
        <span className="mt-1 inline-block">{c.draft_id ? "–" : formatMoney(c.ready_amount, locale)}</span>
      </td>
      <td className="w-12 py-3 pl-0 pr-3 text-right align-top sm:pr-4">
        <SettingsButton onClick={onSettings} name={c.name} />
      </td>
    </tr>
  );
}

function SettingsButton({ onClick, name }: { onClick: () => void; name: string }) {
  const tr = useT();
  const label = tr("Faktureringsuppgifter för {name}", { name });
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="inline-grid size-8 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink">
      <Settings size={15} />
    </button>
  );
}

/** Det som behöver kontrolleras innan kunden faktureras. Inga anmärkningar = grön bock. */
function Issues({ c, fmtDate, month }: { c: BillingCustomer; fmtDate: (iso: string, year?: boolean) => string; month: string }) {
  const tr = useT();
  const locale = useLocale();
  const chips: React.ReactNode[] = [];
  if (c.missing_rate_hours > 0)
    chips.push(
      <Chip key="rate" tone="error" title={tr("Sätt timpris i kundens inställningar (kugghjulet på kundsidan).")}>
        {tr("Timpris saknas · {h}", { h: formatHoursBilling(c.missing_rate_hours, locale) })}
      </Chip>,
    );
  if (!c.fortnox_customer_number) chips.push(<Chip key="fortnox" tone="warning">{tr("Fortnox kundnummer saknas")}</Chip>);
  if (c.pending_hours > 0)
    chips.push(
      <Chip key="pending" tone="warning" title={tr("Tidsförslag som personen inte har godkänt än. De kommer med när de godkänns.")}>
        {tr("{h} ej godkända tidsförslag", { h: formatHoursBilling(c.pending_hours, locale) })}
      </Chip>,
    );
  if (c.oldest_date && c.oldest_date < `${month}-01`)
    chips.push(
      <Chip key="old" tone="info" title={tr("Tid från tidigare månader som inte har fakturerats följer med.")}>
        {tr("Äldre tid från {date}", { date: fmtDate(c.oldest_date) })}
      </Chip>,
    );
  if (c.held_hours > 0) chips.push(<Chip key="held">{tr("{h} pausad", { h: formatHoursBilling(c.held_hours, locale) })}</Chip>);
  if (!chips.length && !c.draft_id) chips.push(<Chip key="ok" tone="success">{tr("Klar att fakturera")}</Chip>);
  return <>{chips}</>;
}

/** Vilken tid som räknas, och från vilket datum Hilltop fakturerar (admin kan ändra). */
function PeriodInfo({
  periodEnd,
  billingStart,
  isAdmin,
  todayISO,
  fmtDate,
}: {
  periodEnd: string;
  billingStart: string;
  isAdmin: boolean;
  todayISO: string;
  fmtDate: (iso: string, year?: boolean) => string;
}) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink-2">
        {tr("Godkänd, debiterbar tid t.o.m. {end}. Tid före {start} räknas som redan fakturerad.", { end: fmtDate(periodEnd, true), start: fmtDate(billingStart, true) })}{" "}
        {isAdmin && !editing && (
          <button type="button" onClick={() => setEditing(true)} className="text-primary hover:underline">
            {tr("Ändra")}
          </button>
        )}
      </p>
      {editing && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-ink-2">{tr("Fakturera tid från")}</span>
          <div className="w-44">
            <DatePicker
              label={tr("Fakturera tid från")}
              value={billingStart}
              todayISO={todayISO}
              onChange={(iso) =>
                startTransition(async () => {
                  const res = await setBillingStart(iso);
                  setError(res.error ?? null);
                  if (!res.error) setEditing(false);
                })
              }
            />
          </div>
          {pending && <Spinner size={14} />}
          <button type="button" onClick={() => setEditing(false)} className="rounded-md px-2 py-1 text-sm text-muted hover:bg-subtle hover:text-ink">
            {tr("Klar")}
          </button>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
