"use client";

import { useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { CalendarDays, Check, Copy, Sparkles } from "lucide-react";
import { deleteAllApiTokens } from "@/lib/actions/apiTokens";
import type { ClaudeConnectionStatus } from "@/lib/mcp/tokens";
import { disconnectGoogle } from "./actions";
import { Notice } from "@/components/Notice";
import { t, type Locale } from "@/lib/i18n";
import { useT } from "@/components/LocaleProvider";

type Msg = { text: string; ok?: boolean } | null;
export type GoogleStatus = "unavailable" | "disconnected" | "connected" | "reconnect";

const NOT_SET_UP = "Inte uppsatt än – nycklar saknas i .env.local";

/** Integrationer: ikon, namn och koppla-knapp. Under varje: reglage för det som går att slå av och på. */
export function Integrations({
  message,
  google,
  claude,
  locale,
}: {
  message: Msg;
  google: GoogleStatus;
  claude: { status: ClaudeConnectionStatus; connected: boolean };
  locale: Locale;
}) {
  return (
    <div className="space-y-4">
      {message && (
        <Notice tone={message.ok ? "success" : "warning"}>{message.text}</Notice>
      )}

      <Card icon={<CalendarDays size={18} />} name="Google" action={<GoogleAction status={google} />} />

      <ClaudeCard status={claude.status} connected={claude.connected} locale={locale} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Byggstenar
// ---------------------------------------------------------------------------

export function Card({
  icon,
  name,
  action,
  children,
}: {
  icon: ReactNode;
  name: string;
  action: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-3 px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">{icon}</span>
        <h3 className="min-w-0 flex-1 font-medium">{name}</h3>
        <div className="flex shrink-0 items-center gap-2">{action}</div>
      </div>
      {children && <ul className="divide-y divide-line border-t border-line">{children}</ul>}
    </section>
  );
}

const primary = "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";
const secondary = "rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink disabled:border-transparent";

export function Unavailable({ title = NOT_SET_UP, label = "Koppla" }: { title?: string; label?: string } = {}) {
  const tr = useT();
  return (
    <button type="button" disabled title={tr(title)} className={primary}>
      {tr(label)}
    </button>
  );
}

function Disconnect({ action, onDone }: { action: () => Promise<{ error?: string }>; onDone?: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const tr = useT();
  return (
    <>
      {error && <span role="alert" className="text-xs text-alert">{error}</span>}
      <button
        type="button"
        aria-busy={pending}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await action();
            setError(res.error ?? null);
            if (!res.error) onDone?.();
          })
        }
        className={secondary}
      >
        {pending ? tr("Kopplar från…") : tr("Koppla från")}
      </button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------------

function GoogleAction({ status }: { status: GoogleStatus }) {
  const tr = useT();
  if (status === "unavailable") return <Unavailable />;
  if (status === "disconnected")
    return (
      <a href="/api/google/connect" className={primary}>
        {tr("Koppla")}
      </a>
    );
  return (
    <>
      {status === "reconnect" && (
        <a href="/api/google/connect" title={tr("Godkänn de nya rättigheterna hos Google")} className={primary}>
          {tr("Koppla om")}
        </a>
      )}
      <Disconnect action={disconnectGoogle} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Claude
// ---------------------------------------------------------------------------

const noSubscribe = () => () => {};

/**
 * Claude kopplas med inloggning (OAuth): connectorn läggs till i Claude med adressen nedan,
 * utan nyckel, och var och en loggar in med sitt Hilltop-konto. Ingen nyckel visas här.
 */
function ClaudeCard({ status, connected, locale }: { status: ClaudeConnectionStatus; connected: boolean; locale: Locale }) {
  const tr = (text: string) => t(locale, text);
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => "");
  const url = `${origin}/api/mcp`;
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loggedOut, setLoggedOut] = useState(false);
  const isConnected = connected && !loggedOut;

  const action =
    status !== "ready" ? <Unavailable /> : isConnected ? <Disconnect action={deleteAllApiTokens} onDone={() => setLoggedOut(true)} /> : null;

  if (status !== "ready" || isConnected) return <Card icon={<Sparkles size={18} />} name="Claude" action={action} />;

  return (
    <Card icon={<Sparkles size={18} />} name="Claude" action={action}>
      <li className="bg-subtle px-5 py-5">
        {error && (
          <div className="mb-4">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        <p className="text-sm font-medium">{tr("Lägg till Hilltop i Claude → Inställningar → Connectors")}</p>
        <p className="text-xs text-muted">{tr("Välj Lägg till anpassad connector, klistra in adressen och logga in med ditt Hilltop-konto.")}</p>
        <div className="mt-4 flex items-center gap-2">
          <input
            readOnly
            value={url}
            aria-label={tr("Adress till Claude")}
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 font-mono text-xs text-ink-2 outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              } catch {
                setError(tr("Kunde inte kopiera – markera adressen och kopiera själv."));
              }
            }}
            className={`${primary} flex items-center gap-1.5`}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? tr("Kopierad") : tr("Kopiera")}
          </button>
        </div>
      </li>
    </Card>
  );
}
