"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { Check, Settings, X } from "lucide-react";
import { useT } from "@/components/LocaleProvider";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { Notice } from "@/components/Notice";
import { Spinner } from "@/components/Spinner";
import type { FortnoxInfo } from "@/lib/billing";
import { disconnectFortnox, saveFortnoxArticle } from "@/lib/actions/fortnox";
import { setBillingStart } from "@/lib/actions/billing";
import { DatePicker } from "@/components/DatePicker";
import { Field } from "./BillingBits";
import { safeAction } from "@/lib/safeAction";

const input = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary";
const primaryBtn =
  "inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-60";

/** Kugghjulet i sidhuvudet (bara admin): faktureringens inställningar, t.ex. kopplingen till Fortnox. */
export function BillingSettingsButton({
  fortnox,
  billingStart,
  todayISO,
  openInitially = false,
}: {
  fortnox: FortnoxInfo;
  billingStart: string;
  todayISO: string;
  openInitially?: boolean;
}) {
  const tr = useT();
  const [open, setOpen] = useState(openInitially);
  // En liten prick bara när något behöver göras (kopplingen har gått ut)
  const attention = fortnox.connected && fortnox.needs_reconnect;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tr("Inställningar")}
        title={tr("Inställningar")}
        className="relative inline-grid size-[34px] shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Settings size={16} />
        {attention && <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-sun-700" />}
      </button>
      {open && <SettingsPanel fortnox={fortnox} billingStart={billingStart} todayISO={todayISO} onClose={() => setOpen(false)} />}
    </>
  );
}

function SettingsPanel({
  fortnox,
  billingStart,
  todayISO,
  onClose: onCloseProp,
}: {
  fortnox: FortnoxInfo;
  billingStart: string;
  todayISO: string;
  onClose: () => void;
}) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [article, setArticle] = useState(fortnox.article_number ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [pending, startTransition] = useTransition();

  const saveArticle = () =>
    startTransition(async () => {
      setError(null);
      setSaved(false);
      const res = await safeAction(saveFortnoxArticle(article));
      if (res.error) setError(res.error);
      else setSaved(true);
    });

  const disconnect = () =>
    startTransition(async () => {
      setError(null);
      const res = await safeAction(disconnectFortnox());
      if (res.error) setError(res.error);
      else onClose();
    });

  const ok = fortnox.connected && !fortnox.needs_reconnect;
  const [start, setStart] = useState(billingStart);
  const changeStart = (iso: string) =>
    startTransition(async () => {
      setError(null);
      const prev = start;
      setStart(iso);
      const res = await safeAction(setBillingStart(iso));
      if (res.error) {
        setError(res.error);
        setStart(prev);
      }
    });

  return (
    <Slideover onClose={onClose} closing={closing} label={tr("Inställningar")} width={440}>
      <header className="flex items-center gap-2 border-b border-line px-6 py-4">
        <h2 className="font-medium">{tr("Inställningar")}</h2>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </header>
      <div className={`flex-1 space-y-8 overflow-y-auto px-6 py-6 ${pending ? "opacity-70" : ""}`}>
        {error && <Notice tone="error">{error}</Notice>}

        {/* Engångsinställning vid bytet från Severa: tid före datumet fakturerades där och tas aldrig med */}
        <section className="space-y-1.5">
          <DatePicker label={tr("Fakturera tid från")} value={start} todayISO={todayISO} onChange={changeStart} />
          <p className="text-xs text-muted">{tr("Tid före datumet räknas som redan fakturerad.")}</p>
        </section>

        <section className="space-y-3">
          <h3 className="text-xs font-medium text-ink-2">Fortnox</h3>
          {!fortnox.configured ? (
            <div className="space-y-2">
              <p className="text-sm text-muted">{tr("Inte uppsatt än")}</p>
              <RedirectUri />
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-xl border border-line px-4 py-3">
              <span aria-hidden className={`size-2 shrink-0 rounded-full ${ok ? "bg-leaf-700" : fortnox.connected ? "bg-sun-700" : "bg-line-strong"}`} />
              <p className="min-w-0 flex-1 truncate text-sm">
                {!fortnox.connected ? tr("Inte kopplat") : fortnox.needs_reconnect ? tr("Kopplingen har gått ut") : (fortnox.company_name ?? tr("Kopplat"))}
              </p>
              {!ok ? (
                // Vanlig länk: adressen skickar vidare till Fortnox
                <a href="/api/fortnox/connect" className={primaryBtn}>
                  {fortnox.connected ? tr("Koppla igen") : tr("Koppla")}
                </a>
              ) : confirmDisconnect ? (
                <span className="flex items-center gap-1">
                  <button type="button" onClick={() => setConfirmDisconnect(false)} className="rounded px-2 py-1 text-sm text-muted hover:bg-subtle hover:text-ink">
                    {tr("Avbryt")}
                  </button>
                  <button type="button" autoFocus onClick={disconnect} className="rounded px-2 py-1 text-sm font-medium text-alert hover:bg-subtle">
                    {tr("Koppla från")}
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmDisconnect(true)} className="rounded px-2 py-1 text-sm text-muted hover:bg-subtle hover:text-ink">
                  {tr("Koppla från")}
                </button>
              )}
            </div>
          )}
        </section>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveArticle();
          }}
        >
          <Field label={tr("Artikel för timmar")} htmlFor="fx-article">
            <div className="flex gap-2">
              <input
                id="fx-article"
                value={article}
                onChange={(e) => {
                  setArticle(e.target.value);
                  setSaved(false);
                }}
                placeholder={tr("t.ex. 1")}
                className={`${input} tabular-nums`}
              />
              <button type="submit" disabled={pending || article === (fortnox.article_number ?? "")} className={btn}>
                {pending ? <Spinner size={14} /> : saved ? <Check size={14} /> : null}
                {saved ? tr("Sparat") : tr("Spara")}
              </button>
            </div>
          </Field>
        </form>
      </div>
    </Slideover>
  );
}

const noSubscribe = () => () => {};

function RedirectUri() {
  const tr = useT();
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  return (
    <input
      readOnly
      value={origin ? `${origin}/api/fortnox/callback` : ""}
      aria-label={tr("Redirect URI")}
      onFocus={(e) => e.currentTarget.select()}
      className="w-full rounded-lg border border-line bg-subtle px-3 py-1.5 font-mono text-xs text-ink-2 outline-none"
    />
  );
}
