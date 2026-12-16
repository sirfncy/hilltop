"use client";

import { useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { Bot, Check, Copy, Sparkles } from "lucide-react";
import { deleteAllApiTokens } from "@/lib/actions/apiTokens";
import { saveClaudeEnabled } from "@/lib/actions/settings";
import type { ClaudeConnectionStatus } from "@/lib/mcp/tokens";
import { Notice } from "@/components/Notice";
import { t, type Locale } from "@/lib/i18n";
import { useT } from "@/components/LocaleProvider";

type Msg = { text: string; ok?: boolean } | null;

const NOT_SET_UP = "Inte uppsatt än – nycklar saknas i .env.local";

/**
 * Integrationer: ikon, namn och koppla-knapp. Under varje: reglage för det som går att slå av och på.
 * Google kopplas automatiskt vid inloggning (se login/actions.ts och auth/callback) och visas inte
 * som ett eget fält – det finns inget att koppla eller koppla från här.
 */
export function Integrations({
  message,
  claude,
  team,
  locale,
}: {
  message: Msg;
  claude: { status: ClaudeConnectionStatus; connected: boolean };
  /** Bara för admin: Claude-funktionerna för hela teamet */
  team: { enabled: boolean; keyMissing: boolean } | null;
  locale: Locale;
}) {
  return (
    <div className="space-y-4">
      {message && (
        <Notice tone={message.ok ? "success" : "warning"}>{message.text}</Notice>
      )}

      {team && <ClaudeTeamCard enabled={team.enabled} keyMissing={team.keyMissing} />}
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
// Claude för teamet (admin)
// ---------------------------------------------------------------------------

/**
 * Admin slår på/av det Claude gör åt alla i Hilltop: dagssammanfattningen, release notes och
 * fakturatexten. Skilt från connectorn nedan, som var och en kopplar i sin egen Claude.
 */
function ClaudeTeamCard({ enabled, keyMissing }: { enabled: boolean; keyMissing: boolean }) {
  const tr = useT();
  const [value, setValue] = useState(enabled);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    const next = !value;
    setValue(next);
    startTransition(async () => {
      const res = await saveClaudeEnabled(next);
      if (res.error) setValue(!next);
      setMsg(res.error ? { text: res.error } : { text: tr("Sparat."), ok: true });
    });
  };

  return (
    <section className="flex items-start gap-3 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <Bot size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 id="claude-team-title" className="font-medium">{tr("Claude i Hilltop")}</h3>
        <p className="mt-0.5 text-sm text-muted">{tr("Skriver fakturatexter och release notes automatiskt och sammanfattar dagen i tidrapporteringen. Gäller hela teamet.")}</p>
        {keyMissing && <p className="mt-1 text-xs text-alert">{tr("Claude är inte uppsatt än (ANTHROPIC_API_KEY saknas).")}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-1">
        {pending && <span className="text-xs text-muted">{tr("Sparar…")}</span>}
        {!pending && msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
        <button
          type="button"
          role="switch"
          aria-checked={value}
          aria-labelledby="claude-team-title"
          onClick={toggle}
          className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${value ? "bg-primary" : "bg-line-strong"}`}
        >
          <span className={`absolute left-0.5 top-0.5 size-4 rounded-full bg-surface transition-transform ${value ? "translate-x-4" : ""}`} />
        </button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Claude (connectorn – din egen Claude)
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

  if (status !== "ready" || isConnected) return <Card icon={<Sparkles size={18} />} name={tr("Hilltop i din Claude")} action={action} />;

  return (
    <Card icon={<Sparkles size={18} />} name={tr("Hilltop i din Claude")} action={action}>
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
