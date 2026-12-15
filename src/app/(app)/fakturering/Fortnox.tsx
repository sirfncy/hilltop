"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { Check, ExternalLink, Link2, Plug, X } from "lucide-react";
import { useLocale, useT } from "@/components/LocaleProvider";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { Notice } from "@/components/Notice";
import { Spinner } from "@/components/Spinner";
import { dateLocale } from "@/lib/i18n";
import type { FortnoxInfo } from "@/lib/billing";
import { disconnectFortnox, saveFortnoxArticle } from "@/lib/actions/fortnox";
import { Field } from "./BillingBits";

const input = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary";
const primaryBtn =
  "inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";
const btn = "inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:opacity-60";

/** Fortnox-knappen i sidhuvudet (bara admin): visar om Fortnox är kopplat och öppnar inställningarna. */
export function FortnoxButton({ fortnox, openInitially = false }: { fortnox: FortnoxInfo; openInitially?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(openInitially);
  const dot = !fortnox.connected ? "bg-line-strong" : fortnox.needs_reconnect ? "bg-sun-700" : "bg-leaf-700";
  const label = !fortnox.connected ? tr("Fortnox ej kopplat") : fortnox.needs_reconnect ? tr("Fortnox behöver kopplas igen") : tr("Fortnox kopplat");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={label}
        className="inline-flex h-[34px] items-center gap-2 rounded-md border border-line bg-surface px-3 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <span aria-hidden className={`size-2 rounded-full ${dot}`} />
        Fortnox
        <span className="sr-only">{label}</span>
      </button>
      {open && <FortnoxPanel fortnox={fortnox} onClose={() => setOpen(false)} />}
    </>
  );
}

function FortnoxPanel({ fortnox, onClose: onCloseProp }: { fortnox: FortnoxInfo; onClose: () => void }) {
  const tr = useT();
  const locale = useLocale();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [article, setArticle] = useState(fortnox.article_number ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [pending, startTransition] = useTransition();
  const since = fortnox.connected_at ? new Date(fortnox.connected_at).toLocaleDateString(dateLocale(locale), { day: "numeric", month: "short", year: "numeric" }) : null;

  const saveArticle = () =>
    startTransition(async () => {
      setError(null);
      setSaved(false);
      const res = await saveFortnoxArticle(article);
      if (res.error) setError(res.error);
      else setSaved(true);
    });

  const disconnect = () =>
    startTransition(async () => {
      setError(null);
      const res = await disconnectFortnox();
      if (res.error) setError(res.error);
      else onClose();
    });

  return (
    <Slideover onClose={onClose} closing={closing} label="Fortnox" width={480}>
      <header className="flex items-center gap-2 border-b border-line px-6 py-4">
        <Plug size={16} className="text-muted" />
        <h2 className="font-medium">Fortnox</h2>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </header>
      <div className={`flex-1 space-y-8 overflow-y-auto px-6 py-6 ${pending ? "opacity-70" : ""}`}>
        {error && <Notice tone="error">{error}</Notice>}

        {!fortnox.configured ? (
          <section className="space-y-3 text-sm">
            <Notice tone="warning" title={tr("Fortnox är inte uppsatt än")}>
              {tr("Det behövs en integration i Fortnox Developer Portal. Be den som sköter Hilltop att lägga in nycklarna.")}
            </Notice>
            <ol className="list-decimal space-y-1.5 pl-5 text-ink-2">
              <li>{tr("Skapa en integration i Fortnox Developer Portal och slå på Service account.")}</li>
              <li>{tr("Lägg till adressen nedan som Redirect URI.")}</li>
              <li>{tr("Lägg in FORTNOX_CLIENT_ID och FORTNOX_CLIENT_SECRET i miljövariablerna och starta om.")}</li>
            </ol>
            <RedirectUri />
          </section>
        ) : (
          <section className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-line px-4 py-3.5">
              <span
                className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${
                  !fortnox.connected ? "bg-subtle text-muted" : fortnox.needs_reconnect ? "bg-sun-100 text-sun-900" : "bg-leaf-100 text-leaf-900"
                }`}
              >
                {fortnox.connected && !fortnox.needs_reconnect ? <Check size={16} /> : <Link2 size={16} />}
              </span>
              <div className="min-w-0 flex-1 text-sm">
                {fortnox.connected ? (
                  <>
                    <p className="font-medium">{fortnox.company_name ?? tr("Kopplat")}</p>
                    <p className="text-xs text-muted">
                      {[fortnox.organization_number, since && fortnox.connected_by_name ? tr("Kopplat {date} av {name}", { date: since, name: fortnox.connected_by_name }) : since].filter(Boolean).join(" · ")}
                    </p>
                    {fortnox.needs_reconnect && <p className="mt-1.5 text-xs text-sun-900">{tr("Fortnox godtar inte längre kopplingen (den gäller i 45 dagar utan användning). Koppla igen.")}</p>}
                  </>
                ) : (
                  <>
                    <p className="font-medium">{tr("Inte kopplat")}</p>
                    <p className="text-xs text-muted">{tr("Koppla en gång för hela företaget. Du loggar in i Fortnox och godkänner kopplingen (kräver att du är systemadministratör där).")}</p>
                  </>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(!fortnox.connected || fortnox.needs_reconnect) && (
                // Vanlig länk: adressen skickar vidare till Fortnox
                <a href="/api/fortnox/connect" className={primaryBtn}>
                  <ExternalLink size={14} />
                  {fortnox.connected ? tr("Koppla igen") : tr("Koppla Fortnox")}
                </a>
              )}
              {fortnox.connected &&
                (confirmDisconnect ? (
                  <span className="flex items-center gap-1 rounded-md border border-line bg-surface p-1">
                    <span className="px-2 text-sm text-ink-2">{tr("Koppla från för alla?")}</span>
                    <button type="button" onClick={() => setConfirmDisconnect(false)} className="rounded px-2 py-1 text-sm text-muted hover:bg-subtle hover:text-ink">
                      {tr("Avbryt")}
                    </button>
                    <button type="button" autoFocus onClick={disconnect} className="rounded px-2 py-1 text-sm font-medium text-alert hover:bg-subtle">
                      {tr("Koppla från")}
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmDisconnect(true)} className={btn}>
                    {tr("Koppla från")}
                  </button>
                ))}
            </div>
          </section>
        )}

        <section className="space-y-3">
          <h3 className="text-xs font-medium uppercase tracking-wider text-muted">{tr("Så skickas fakturorna")}</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-2">
            <li>{tr("Godkända fakturor skapas i Fortnox som ej bokförda. Där bokför och skickar ni dem till kunden som vanligt.")}</li>
            <li>{tr("Kunden väljs med Fortnox kundnummer, som sätts i kundens faktureringsuppgifter.")}</li>
            <li>{tr("Period, rader, referenser, betalningsvillkor och fakturatext följer med. Vår referens blir kundens projektledare.")}</li>
            <li>{tr("En faktura skapas aldrig två gånger – Hilltop kollar först om den redan finns i Fortnox.")}</li>
          </ul>
        </section>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            saveArticle();
          }}
        >
          <Field
            label={tr("Artikel för timmar")}
            htmlFor="fx-article"
            hint={tr("Valfritt. Artikelnumret i Fortnox som tidsraderna bokförs på (t.ex. Konsulttimme). Tomt = Fortnox standardkonto för försäljning.")}
          >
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
