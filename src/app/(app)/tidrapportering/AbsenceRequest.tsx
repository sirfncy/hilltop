"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Palmtree, X } from "lucide-react";
import { requestAbsence } from "@/lib/actions/absence";
import { ABSENCE_LABEL, type AbsenceKind } from "@/lib/absence";

const KINDS: { value: AbsenceKind; hint: string }[] = [
  { value: "semester", hint: "Betald semester" },
  { value: "ledighet", hint: "Tjänstledigt, föräldraledigt m.m." },
  { value: "vab", hint: "Vård av sjukt barn" },
];

/** Knapp + sidopanel för att ansöka om semester, ledighet eller VAB. */
export function AbsenceRequest({ todayISO, dailyHours }: { todayISO: string; dailyHours: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Palmtree size={16} />
        Ledighet / VAB
      </button>
      {open && <Panel todayISO={todayISO} dailyHours={dailyHours} onClose={() => setOpen(false)} />}
    </>
  );
}

function Panel({ todayISO, dailyHours, onClose }: { todayISO: string; dailyHours: number; onClose: () => void }) {
  const [kind, setKind] = useState<AbsenceKind>("semester");
  const [start, setStart] = useState(todayISO);
  const [end, setEnd] = useState(todayISO);
  const [fullDay, setFullDay] = useState(true);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    panel.current?.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus();
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const submit = () => {
    const h = fullDay ? null : Number(hours.replace(",", ".").replace(/h$/, "").trim());
    if (!fullDay && (!h || !Number.isFinite(h))) return setError("Skriv hur många timmar per dag, t.ex. 4.");
    startTransition(async () => {
      const res = await requestAbsence({ kind, startDate: start, endDate: end, hoursPerDay: h, note });
      if (res.error) return setError(res.error);
      setSent(true);
    });
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="absence-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[420px] flex-col border-l border-line bg-surface shadow-2xl"
      >
        <header className="flex items-center border-b border-line px-6 py-3">
          <h2 id="absence-title" className="font-display text-lg font-medium">
            Ansök om ledighet
          </h2>
          <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>

        {sent ? (
          <div className="flex flex-1 flex-col items-start gap-3 px-6 py-8">
            <p className="font-medium">Ansökan är skickad</p>
            <p className="text-sm text-ink-2">Admin eller ekonomi godkänner den. Du ser hur det går under ”Mina ansökningar”.</p>
            <button type="button" onClick={onClose} className="mt-2 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover">
              Klar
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
                <legend className="text-xs text-ink-2">Typ</legend>
                <div className="mt-1 grid gap-2">
                  {KINDS.map((k) => (
                    <label
                      key={k.value}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${kind === k.value ? "border-primary bg-primary-soft/40" : "border-line hover:bg-subtle"}`}
                    >
                      <input type="radio" name="kind" value={k.value} checked={kind === k.value} onChange={() => setKind(k.value)} className="accent-[var(--color-primary)]" />
                      <span className="text-sm font-medium">{ABSENCE_LABEL[k.value]}</span>
                      <span className="text-xs text-muted">{k.hint}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-xs text-ink-2">Från</span>
                  <input
                    type="date"
                    required
                    value={start}
                    onChange={(e) => {
                      setStart(e.target.value);
                      if (end < e.target.value) setEnd(e.target.value);
                    }}
                    className="mt-1 w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs text-ink-2">Till och med</span>
                  <input
                    type="date"
                    required
                    min={start}
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
                  />
                </label>
              </div>

              <fieldset>
                <legend className="text-xs text-ink-2">Omfattning</legend>
                <div className="mt-1 flex flex-wrap items-center gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="radio" name="scope" checked={fullDay} onChange={() => setFullDay(true)} className="accent-[var(--color-primary)]" />
                    Hela dagar <span className="text-muted">({String(dailyHours).replace(".", ",")} h)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="scope" checked={!fullDay} onChange={() => setFullDay(false)} className="accent-[var(--color-primary)]" />
                    Del av dag
                  </label>
                  {!fullDay && (
                    <span className="flex items-baseline gap-1 rounded-md border border-line px-2 py-1 focus-within:border-primary">
                      <input
                        value={hours}
                        onChange={(e) => setHours(e.target.value)}
                        inputMode="decimal"
                        autoFocus
                        placeholder="4"
                        aria-label="Timmar per dag"
                        className="w-10 bg-transparent text-right tabular-nums outline-none"
                      />
                      <span className="text-xs text-muted">h/dag</span>
                    </span>
                  )}
                </div>
              </fieldset>

              <label className="block">
                <span className="block text-xs text-ink-2">
                  Kommentar <span className="text-muted">(valfritt)</span>
                </span>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={kind === "vab" ? "T.ex. vilket barn" : "Något som är bra att veta"}
                  className="mt-1 w-full resize-none rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
                />
              </label>

              {error && (
                <p role="alert" className="text-sm text-alert">
                  {error}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
              <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
                Avbryt
              </button>
              <button
                type="submit"
                disabled={pending}
                className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
              >
                {pending ? "Skickar…" : "Skicka ansökan"}
              </button>
            </div>
          </form>
        )}
      </aside>
    </>
  );
}
