"use client";

import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useEffect, useRef, useState, useTransition } from "react";
import { Palmtree, X } from "lucide-react";
import { requestAbsence } from "@/lib/actions/absence";
import { ABSENCE_LABEL, type AbsenceKind, type VacationBalance } from "@/lib/absence";
import { holidayName, isWorkday } from "@/lib/holidays";
import { DatePicker } from "@/components/DatePicker";
import { Notice } from "@/components/Notice";
import { useT } from "@/components/LocaleProvider";
import { OPEN_ABSENCE } from "@/lib/dockEvents";
import { safeAction } from "@/lib/safeAction";

const KINDS: { value: AbsenceKind; hint: string }[] = [
  { value: "semester", hint: "Betald semester" },
  { value: "foraldraledighet", hint: "Föräldraledigt" },
  { value: "ledighet", hint: "Tjänstledigt m.m." },
  { value: "vab", hint: "Vård av sjukt barn – behöver inte godkännas" },
  { value: "sjuk", hint: "Sjukanmälan – behöver inte godkännas" },
];

const selfApproved = (kind: AbsenceKind) => kind === "sjuk" || kind === "vab";

type Tr = (text: string, vars?: Record<string, string | number>) => string;
const dayText = (n: number, tr: Tr) => tr(n === 1 ? "{n} dag" : "{n} dagar", { n: String(Math.round(n * 10) / 10).replace(".", ",") });

/** Knapp + sidopanel för att ansöka om ledighet eller anmäla sjukdom. */
export function AbsenceRequest({ todayISO, dailyHours, vacation }: { todayISO: string; dailyHours: number; vacation: VacationBalance | null }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  // Det tomma läget under Ansökningar kan öppna panelen (openAbsence i lib/dockEvents)
  useEffect(() => {
    const onAsk = () => setOpen(true);
    window.addEventListener(OPEN_ABSENCE, onAsk);
    return () => window.removeEventListener(OPEN_ABSENCE, onAsk);
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Palmtree size={16} />
        {tr("Frånvaro")}
      </button>
      {open && <Panel todayISO={todayISO} dailyHours={dailyHours} vacation={vacation} onClose={() => setOpen(false)} />}
    </>
  );
}

function Panel({ todayISO, dailyHours, vacation, onClose: onCloseProp }: { todayISO: string; dailyHours: number; vacation: VacationBalance | null; onClose: () => void }) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const noVacation = vacation != null && vacation.remaining <= 0;
  const [kind, setKind] = useState<AbsenceKind>("semester");
  const [start, setStart] = useState(todayISO);
  const [end, setEnd] = useState(todayISO);
  const [endChosen, setEndChosen] = useState(false);
  const [partDay, setFullDay_] = useState(false);
  // Semester är alltid hela dagar
  const fullDay = kind === "semester" || !partDay;
  const setFullDay = (full: boolean) => setFullDay_(!full);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    panel.current?.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
  }, []);

  // Arbetsdagar (eller andel av dag) som ansökan tar – röda dagar drar ingen semester
  // Saldot gäller semesterperioden, så bara dagar i den räknas mot det (nästa period har egna dagar)
  const periodStart = vacation?.periodStart ?? `${todayISO.slice(0, 4)}-01-01`;
  const periodEnd = vacation?.periodEnd ?? `${todayISO.slice(0, 4)}-12-31`;
  let weekdays = 0;
  for (let d = new Date(`${start}T12:00`); d <= new Date(`${end}T12:00`); d.setDate(d.getDate() + 1)) {
    const iso = d.toLocaleDateString("sv-SE");
    if (iso >= periodStart && iso <= periodEnd && isWorkday(iso)) weekdays++;
  }
  const partHours = Number(hours.replace(",", ".")) || 0;
  const askedDays = fullDay ? weekdays : weekdays * Math.min(partHours / dailyHours, 1);
  // Fler dagar än man har går bra – överskottet blir obetald ledighet
  const unpaidDays = kind === "semester" && vacation != null ? Math.max(0, askedDays - Math.max(vacation.remaining, 0)) : 0;

  // Det som bokas oavsett period och typ: arbetsdagar i intervallet (helger och röda dagar räknas inte)
  let bookedWorkdays = 0;
  let redDays = 0;
  for (let d = new Date(`${start}T12:00`); d <= new Date(`${end}T12:00`); d.setDate(d.getDate() + 1)) {
    const day = d.toLocaleDateString("sv-SE");
    if (isWorkday(day)) bookedWorkdays++;
    else if (d.getDay() !== 0 && d.getDay() !== 6 && holidayName(day)) redDays++;
  }
  const booked = fullDay ? bookedWorkdays : bookedWorkdays * Math.min(partHours / dailyHours, 1);

  const submit = () => {
    const h = fullDay ? null : Number(hours.replace(",", ".").replace(/h$/, "").trim());
    if (!fullDay && (!h || !Number.isFinite(h))) return setError(tr("Skriv hur många timmar per dag, t.ex. 4."));
    startTransition(async () => {
      const res = await safeAction(requestAbsence({ kind, startDate: start, endDate: end, hoursPerDay: h, note }));
      if (res.error) return setError(res.error);
      setSent(true);
    });
  };

  return (
    <Slideover onClose={onClose} closing={closing} labelledBy="absence-title" width={420} panelRef={panel}>
    <header className="flex items-center border-b border-line px-6 py-3">
      <h2 id="absence-title" className="font-display text-lg font-medium">
        {tr("Frånvaro")}
      </h2>
      <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
        <X size={18} />
      </button>
    </header>

    {sent ? (
      <div className="flex flex-1 flex-col items-start gap-3 px-6 py-8">
        <p className="font-medium">{selfApproved(kind) ? tr("Anmälan är registrerad") : tr("Ansökan är skickad")}</p>
        <p className="text-sm text-ink-2">
          {kind === "sjuk"
            ? tr("Krya på dig! Admin har fått en notis.")
            : kind === "vab"
              ? tr("Admin har fått en notis.")
              : tr("Admin får en notis och godkänner eller nekar. Du ser hur det går under ”Min frånvaro”.")}
        </p>
        <button type="button" onClick={onClose} className="mt-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover">
          {tr("Klar")}
        </button>
      </div>
    ) : (
      <form
        className="flex flex-1 flex-col overflow-y-auto"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex-1 space-y-5 px-6 py-5">
          <fieldset>
            <legend className="text-xs text-ink-2">{tr("Typ")}</legend>
            <div className="mt-1 grid gap-2">
              {KINDS.map((k) => {
                return (
                  <label
                    key={k.value}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                      kind === k.value ? "cursor-pointer border-primary bg-primary-soft/40" : "cursor-pointer border-line hover:bg-subtle"
                    }`}
                  >
                    <input
                      type="radio"
                      name="kind"
                      value={k.value}
                      checked={kind === k.value}
                      onChange={() => setKind(k.value)}
                      className="accent-[var(--color-primary)]"
                    />
                    <span className="text-sm font-medium">{tr(ABSENCE_LABEL[k.value])}</span>
                    <span className="text-xs text-muted">
                      {k.value === "semester" && vacation ? (noVacation ? tr("Inga dagar kvar") : tr("{n} kvar", { n: dayText(vacation.remaining, tr) })) : tr(k.hint)}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <DatePicker
              label={tr("Från")}
              value={start}
              todayISO={todayISO}
              onChange={(v) => {
                setStart(v);
                if (end < v) setEnd(v);
              }}
            />
            <DatePicker
              label={tr("Till och med")}
              value={end}
              todayISO={todayISO}
              min={start}
              rangeFrom={start}
              align="right"
              onChange={(v) => {
                setEnd(v);
                setEndChosen(true);
              }}
            />
          </div>

          {kind !== "semester" && (
          <fieldset>
            <legend className="text-xs text-ink-2">{tr("Omfattning")}</legend>
            <div role="radiogroup" aria-label={tr("Omfattning")} className="mt-1 grid grid-cols-2 gap-2">
              {[true, false].map((full) => {
                const active = fullDay === full;
                return (
                  <div
                    key={String(full)}
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setFullDay(full)}
                    onKeyDown={(e) => {
                      if (e.key === " " || e.key === "Enter") {
                        e.preventDefault();
                        setFullDay(full);
                      }
                    }}
                    className={`cursor-pointer rounded-lg border px-3 py-2 text-left outline-none focus-visible:border-primary ${active ? "border-primary bg-primary-soft" : "border-line hover:border-line-strong"}`}
                  >
                    <span className="block text-sm font-medium">{full ? tr("Hela dagar") : tr("Del av dag")}</span>
                    <span className="flex h-6 items-center text-xs text-muted">
                      {full ? (
                        `${String(dailyHours).replace(".", ",")} ${tr("h/dag")}`
                      ) : active ? (
                        <span className="flex items-baseline gap-1 rounded border border-line bg-surface px-1.5 focus-within:border-primary">
                          <input
                            value={hours}
                            onChange={(e) => setHours(e.target.value)}
                            inputMode="decimal"
                            autoFocus
                            placeholder="4"
                            aria-label={tr("Timmar per dag")}
                            className="w-8 bg-transparent text-right tabular-nums text-ink outline-none"
                          />
                          <span>{tr("h/dag")}</span>
                        </span>
                      ) : (
                        tr("Ange antal timmar")
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </fieldset>
          )}

          <label className="block">
            <span className="block text-xs text-ink-2">
              {tr("Kommentar")} <span className="text-muted">{tr("(valfritt)")}</span>
            </span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={kind === "vab" ? tr("T.ex. vilket barn") : tr("Något som är bra att veta")}
              className="mt-1 w-full resize-none rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
            />
          </label>

          {endChosen && (
            <Notice tone="info" title={booked > 0 ? tr("{n} valda", { n: dayText(booked, tr) }) : tr("Inga arbetsdagar valda")}>
              {booked > 0
                ? redDays > 0
                  ? tr("Helger och röda dagar ({n}) räknas inte.", { n: redDays })
                  : tr("Helger räknas inte.")
                : tr("Perioden består bara av helger och röda dagar.")}
            </Notice>
          )}
          {unpaidDays > 1e-6 && (
            <Notice tone="warning" title={tr("Fler semesterdagar än du har kvar")}>
              {noVacation
                ? tr("Du har inga semesterdagar kvar, så {n} blir obetald ledighet.", { n: dayText(unpaidDays, tr) })
                : tr("Perioden tar {asked} i semesterperioden men du har {left} kvar. {unpaid} blir obetald ledighet.", {
                    asked: dayText(askedDays, tr),
                    left: dayText(vacation!.remaining, tr),
                    unpaid: dayText(unpaidDays, tr).replace(/^./, (c) => c.toUpperCase()),
                  })}
            </Notice>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
          <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
            {tr("Avbryt")}
          </button>
          <button
            aria-busy={pending}
            type="submit"
            disabled={pending}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {pending ? tr("Skickar…") : kind === "sjuk" ? tr("Anmäl sjuk") : kind === "vab" ? tr("Anmäl VAB") : tr("Skicka ansökan")}
          </button>
        </div>
      </form>
    )}
    </Slideover>
  );
}
