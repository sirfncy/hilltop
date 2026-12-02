"use client";

import { useState, useTransition } from "react";
import { Check, Copy, KeyRound, Sparkles, Trash2 } from "lucide-react";
import { createApiToken, deleteApiToken } from "@/lib/actions/apiTokens";
import type { ApiTokenInfo, ClaudeConnectionStatus } from "@/lib/mcp/tokens";

const dateFmt = new Intl.DateTimeFormat("sv-SE", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Stockholm" });
const fmt = (iso: string) => dateFmt.format(new Date(iso));

/** Koppla Hilltop till Claude: personliga nycklar och adressen till connectorn. */
export function ClaudeConnection({ status, tokens }: { status: ClaudeConnectionStatus; tokens: ApiTokenInfo[] }) {
  const [name, setName] = useState("");
  const [created, setCreated] = useState<{ url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ready = status === "ready";

  const create = () =>
    startTransition(async () => {
      setError(null);
      const res = await createApiToken(name);
      if (res.error || !res.token) {
        setError(res.error ?? "Nyckeln kunde inte skapas.");
        return;
      }
      setName("");
      setCopied(false);
      setCreated({ url: `${window.location.origin}/api/mcp?token=${res.token}` });
    });

  const remove = (id: string) =>
    startTransition(async () => {
      setError(null);
      const res = await deleteApiToken(id);
      if (res.error) setError(res.error);
    });

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
    } catch {
      setError("Kunde inte kopiera – markera adressen och kopiera själv.");
    }
  };

  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <Sparkles size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">Claude</h3>
        <p className="mt-0.5 text-sm text-muted">
          Låt Claude rapportera tid, skapa ärenden och flytta dem åt dig – t.ex. ”rapportera 2 h på Severa-synk”.
          Claude gör bara det du själv har behörighet till.
        </p>

        {status === "demo" && <p className="mt-2 text-xs text-muted">Finns när Supabase är kopplat.</p>}
        {status === "missing-key" && (
          <p className="mt-2 text-xs text-muted">Inte uppsatt än: lägg in SUPABASE_SECRET_KEY i .env.local.</p>
        )}

        {ready && (
          <>
            {created ? (
              <div className="mt-4 rounded-lg border border-line bg-subtle px-4 py-3">
                <p className="text-sm font-medium">Din adress till Claude</p>
                <p className="mt-0.5 text-xs text-muted">
                  Visas bara nu. Adressen innehåller din nyckel – dela den inte med någon.
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    readOnly
                    value={created.url}
                    aria-label="Adress till Claude-connectorn"
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-xs text-ink-2 outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={copy}
                    className="flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover"
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? "Kopierad" : "Kopiera"}
                  </button>
                </div>
                <ol className="mt-3 list-decimal space-y-0.5 pl-5 text-sm text-ink-2">
                  <li>Öppna Claude → Inställningar → Connectors.</li>
                  <li>Välj Lägg till egen connector.</li>
                  <li>Ge den namnet Hilltop och klistra in adressen.</li>
                </ol>
                <button
                  type="button"
                  onClick={() => setCreated(null)}
                  className="mt-3 text-sm text-primary hover:underline"
                >
                  Klar
                </button>
              </div>
            ) : (
              <form
                className="mt-3 flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  create();
                }}
              >
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Namn, t.ex. Claude på jobbdatorn"
                  aria-label="Namn på nyckeln"
                  maxLength={80}
                  className="min-w-0 flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={pending || !name.trim()}
                  className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  {pending ? "Skapar…" : "Skapa nyckel"}
                </button>
              </form>
            )}

            {error && <p role="alert" className="mt-2 text-xs text-alert">{error}</p>}

            {tokens.length > 0 && (
              <ul className="mt-4 divide-y divide-line border-t border-line">
                {tokens.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2.5">
                    <KeyRound size={14} className="shrink-0 text-muted" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{t.name}</p>
                      <p className="text-xs text-muted">
                        Skapad {fmt(t.created_at)} · {t.last_used_at ? `senast använd ${fmt(t.last_used_at)}` : "inte använd än"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => remove(t.id)}
                      aria-label={`Ta bort nyckeln ${t.name}`}
                      className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted hover:bg-subtle hover:text-ink disabled:opacity-50"
                    >
                      <Trash2 size={14} />
                      Ta bort
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-3 text-xs text-muted">
              Claudes egna connectors kan inte skicka nyckeln separat, därför ligger den i adressen. Ta bort nyckeln här
              om adressen hamnat fel – då slutar den fungera direkt.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
