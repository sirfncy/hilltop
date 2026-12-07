"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Building2, CalendarDays, Check, Copy, Hash, Landmark, Mail, Send, Sparkles } from "lucide-react";
import { FilterMenu } from "@/components/FilterMenu";
import { createApiToken, deleteAllApiTokens } from "@/lib/actions/apiTokens";
import { disconnectSlack, runGmailIntakeNow, saveAiIntake, saveSlackBotToken, setSlackProject } from "@/lib/actions/intake";
import { saveFeaturePref } from "@/lib/actions/users";
import { syncRoomsNow } from "@/lib/actions/rooms";
import type { RoomSyncStatus } from "@/lib/data/rooms";
import type { AiIntakeSettingsProps } from "@/lib/intake/settings";
import type { Feature, FeaturePrefs } from "@/lib/integrations";
import type { ClaudeConnectionStatus } from "@/lib/mcp/tokens";
import { disconnectGoogle } from "./actions";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { t, type Locale } from "@/lib/i18n";
import { formatInTz } from "@/lib/timezone";

type Msg = { text: string; ok?: boolean } | null;
export type GoogleStatus = "unavailable" | "disconnected" | "connected" | "reconnect";

const NOT_SET_UP = "Inte uppsatt än – nycklar saknas i .env.local";

/** Integrationer: ikon, namn och koppla-knapp. Under varje: reglage för det som går att slå av och på. Admin ser även Globala integrationer (gäller hela organisationen). */
export function Integrations({
  message,
  prefs: initialPrefs,
  google,
  claude,
  intake,
  rooms,
  postmark,
  locale,
}: {
  message: Msg;
  prefs: FeaturePrefs;
  google: GoogleStatus;
  claude: { status: ClaudeConnectionStatus; connected: boolean };
  intake: AiIntakeSettingsProps;
  /** Bara för admin: mötesrum hämtade från organisationen */
  rooms: RoomSyncStatus | null;
  /** Är POSTMARK_SERVER_TOKEN och POSTMARK_FROM satta? */
  postmark: boolean;
  locale: Locale;
}) {
  const [prefs, setPrefs] = useState(initialPrefs);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const feature = (key: Feature) => ({
    on: prefs[key] ?? true,
    onChange: (on: boolean) => {
      const before = prefs;
      setPrefs({ ...prefs, [key]: on });
      startTransition(async () => {
        const res = await saveFeaturePref(key, on);
        if (res.error) {
          setPrefs(before);
          setError(res.error);
        } else setError(null);
      });
    },
  });

  const googleOn = google === "connected" || google === "reconnect";
  const tr = (text: string) => t(locale, text);
  // Varför ett reglage är grått – visas i stället för förklaringen
  const needGoogle = googleOn ? null : google === "unavailable" ? tr("Google är inte uppsatt än.") : tr("Koppla Google för att slå på.");
  const needClaude = claude.connected ? null : claude.status !== "ready" ? tr("Claude är inte uppsatt än.") : tr("Koppla Claude för att slå på.");

  return (
    <div className="space-y-4">
      {message && (
        <Notice tone={message.ok ? "success" : "warning"}>{message.text}</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      <Card icon={<CalendarDays size={18} />} name="Google" action={<GoogleAction status={google} />} grouped>
        <Group label={tr("Kalender")} />
        <Toggle label={tr("Visa möten i veckoplanen")} hint={tr("Dina möten syns bredvid ärendena i veckan.")} reason={needGoogle} {...feature("calendar_week")} />
        <Toggle label={tr("Möten blir tid att godkänna")} hint={tr("Avslutade möten föreslås som tid i tidrapporteringen.")} reason={needGoogle} {...feature("calendar_time")} />
        <Toggle label={tr("Visa om deltagare och rum är upptagna")} hint={tr("När du bokar ett möte i Hilltop.")} reason={needGoogle} {...feature("calendar_busy")} />
        <Group label={tr("Inkorg")} />
        <Toggle label={tr("Visa mötesinbjudningar i Inkorgen")} hint={tr("Inbjudningar du inte svarat på än.")} reason={needGoogle} {...feature("inbox_invites")} />
        <Toggle label={tr("Visa olästa mejl i Inkorgen")} hint={tr("Avsändare och ämne från Gmail – öppnas i Gmail.")} reason={needGoogle} {...feature("inbox_mail")} />
      </Card>

      <ClaudeCard status={claude.status} connected={claude.connected}>
        <Group label={tr("När du chattar med Claude")} />
        <Toggle label={tr("Rapportera tid")} hint={tr("Be Claude rapportera tid på ett ärende.")} reason={needClaude} {...feature("claude_time")} />
        <Toggle label={tr("Skapa och flytta ärenden")} hint={tr("Claude kan skapa ärenden och ändra status.")} reason={needClaude} {...feature("claude_tasks")} />
        <Group label={tr("I Hilltop")} />
        <Toggle label={tr("Sammanfatta min dag")} hint={tr("En knapp i tidrapporteringen där Claude beskriver vad du gjort under dagen.")} reason={needClaude} {...feature("claude_day_summary")} />
        <GmailToggle intake={intake} google={google} tr={tr} />
        <IntakeLog recent={intake.recent} tr={tr} />
      </ClaudeCard>

      {rooms && (
        <div className="pt-6">
          <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-muted">{t(locale, "Globala integrationer")}</h2>
          <div className="space-y-4">
            <Card icon={<Building2 size={18} />} name="Google Workspace" action={null}>
              <RoomsRow status={rooms} googleOn={googleOn} />
            </Card>
            {intake.slack && <SlackCard intake={intake} locale={locale} />}
            <Card icon={<Send size={18} />} name="Postmark" action={postmark ? <span className="text-sm text-muted">{t(locale, "Kopplad")}</span> : <Unavailable />} />
            <Card icon={<Landmark size={18} />} name="Fortnox" action={<Unavailable title={t(locale, "Kommer snart – kopplingen är inte byggd än")} label={t(locale, "Koppla")} />} />
          </div>
        </div>
      )}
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
  grouped,
  children,
}: {
  icon: ReactNode;
  name: string;
  action: ReactNode;
  /** Raderna är uppdelade med <Group> – då ritas inga linjer mellan varje rad */
  grouped?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-3 px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">{icon}</span>
        <h3 className="min-w-0 flex-1 font-medium">{name}</h3>
        <div className="flex shrink-0 items-center gap-2">{action}</div>
      </div>
      {children && <ul className={grouped ? "pb-2" : "divide-y divide-line border-t border-line"}>{children}</ul>}
    </section>
  );
}

function Group({ label }: { label: string }) {
  return (
    <li className="flex items-center gap-3 px-5 pb-1 pt-4 text-xs text-muted">
      {label}
      <span aria-hidden className="flex-1 border-t border-line" />
    </li>
  );
}

function Toggle({
  label,
  hint,
  reason,
  on,
  onChange,
  children,
}: {
  label: string;
  /** Kort förklaring av vad reglaget gör */
  hint?: string;
  /** Varför reglaget inte går att använda just nu (null = det går) */
  reason?: string | null;
  on: boolean;
  onChange: (on: boolean) => void;
  /** Visas under reglaget när det är på, t.ex. val av projekt */
  children?: ReactNode;
}) {
  const disabled = Boolean(reason);
  const shown = on && !disabled;
  return (
    <li className="px-5 py-3.5">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className={`text-sm ${disabled ? "text-muted" : "font-medium"}`}>{label}</p>
          {(reason || hint) && <p className="mt-0.5 text-xs text-muted">{reason ?? hint}</p>}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={shown}
          aria-label={label}
          disabled={disabled}
          onClick={() => onChange(!on)}
          className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:bg-disabled ${shown ? "bg-primary" : "bg-line-strong"}`}
        >
          <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow transition-all ${shown ? "left-[18px]" : "left-0.5"}`} />
        </button>
      </div>
      {shown && children && <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">{children}</div>}
    </li>
  );
}

const primary = "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";
const secondary = "rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink disabled:border-transparent";

export function Unavailable({ title = NOT_SET_UP, label = "Koppla" }: { title?: string; label?: string } = {}) {
  return (
    <button type="button" disabled title={title} className={primary}>
      {label}
    </button>
  );
}

function Disconnect({ action, onDone }: { action: () => Promise<{ error?: string }>; onDone?: () => void }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <span role="alert" className="text-xs text-alert">{error}</span>}
      <button
        type="button"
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
        {pending ? "Kopplar från…" : "Koppla från"}
      </button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------------

function GoogleAction({ status }: { status: GoogleStatus }) {
  if (status === "unavailable") return <Unavailable />;
  if (status === "disconnected")
    return (
      <a href="/api/google/connect" className={primary}>
        Koppla
      </a>
    );
  return (
    <>
      {status === "reconnect" && (
        <a href="/api/google/connect" title="Godkänn de nya rättigheterna hos Google" className={primary}>
          Koppla om
        </a>
      )}
      <Disconnect action={disconnectGoogle} />
    </>
  );
}

function GmailToggle({ intake, google, tr }: { intake: AiIntakeSettingsProps; google: GoogleStatus; tr: (s: string) => string }) {
  const { demo, missing, projects } = intake;
  const [on, setOn] = useState(intake.gmail.enabled);
  const [projectId, setProjectId] = useState(intake.projectId ?? "");
  const [msg, setMsg] = useState<Msg>(null);
  const [, startTransition] = useTransition();
  const [running, startRun] = useTransition();
  const reason =
    demo || missing.anthropic || missing.service
      ? tr("Inte uppsatt än – nycklar saknas.")
      : google === "unavailable" || google === "disconnected"
        ? tr("Kräver att Google är kopplat.")
        : intake.gmail.hasScope === false
          ? tr("Koppla om Google och godkänn Gmail.")
          : null;

  const save = (input: Parameters<typeof saveAiIntake>[0]) =>
    startTransition(async () => {
      const res = await saveAiIntake(input);
      setMsg(res.error ? { text: res.error } : null);
    });

  return (
    <Toggle
      label={tr("Skapa ärenden från mejl")}
      hint={tr("Claude läser nya mejl i din Gmail och gör ärenden av det som är uppgifter.")}
      reason={reason}
      on={on}
      onChange={(next) => {
        setOn(next);
        save({ gmail: next });
      }}
    >
      <span className="text-ink-2">{tr("Claude väljer projekt. Om osäker:")}</span>
      <FilterMenu
        label={tr("Projekt när Claude är osäker (mejl)")}
        allLabel={tr("Hoppa över")}
        options={projects}
        value={projectId}
        searchPlaceholder={tr("Sök projekt…")}
        onChange={(v) => {
          setProjectId(v);
          save({ projectId: v || null });
        }}
      />
      <button
        type="button"
        disabled={running}
        onClick={() =>
          startRun(async () => {
            const res = await runGmailIntakeNow();
            setMsg(res.error ? { text: res.error } : { text: `${res.created ?? 0} ${tr("nya ärenden.")}`, ok: true });
          })
        }
        className="text-sm text-primary hover:underline disabled:text-disabled-ink disabled:no-underline"
      >
        {running ? tr("Läser mejl…") : tr("Läs mejl nu")}
      </button>
      {msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
    </Toggle>
  );
}

/** Admin: mötesrummen hämtas från organisationens rumskatalog i Google och uppdateras varje dygn. */
function RoomsRow({ status, googleOn }: { status: RoomSyncStatus; googleOn: boolean }) {
  const tz = useTimeZone();
  const [msg, setMsg] = useState<Msg>(null);
  const [consent, setConsent] = useState(false);
  const [pending, startTransition] = useTransition();
  const synced = status.syncedAt
    ? `${status.count} rum · hämtade ${formatInTz(status.syncedAt, tz, { day: "numeric", month: "short" })}`
    : null;

  return (
    <li className="px-5 py-3">
      <div className="flex items-center gap-4">
        <span className={`min-w-0 flex-1 text-sm ${googleOn ? "" : "text-muted"}`}>
          Mötesrum från organisationen
          {synced && <span className="ml-2 text-xs text-muted">{synced}</span>}
        </span>
        <button
          type="button"
          disabled={!googleOn || pending}
          title="Kräver ett Google-konto som är admin i Google Workspace"
          onClick={() =>
            startTransition(async () => {
              const res = await syncRoomsNow();
              setConsent(Boolean(res.needsConsent));
              if (res.needsConsent) return setMsg(null);
              setMsg(res.error ? { text: res.error } : { text: `${res.count} rum hämtade.`, ok: true });
            })
          }
          className="shrink-0 text-sm text-primary hover:underline disabled:cursor-not-allowed disabled:text-disabled-ink disabled:no-underline"
        >
          {pending ? "Hämtar…" : synced ? "Hämta igen" : "Hämta"}
        </button>
      </div>
      {consent && (
        <p className="mt-1 text-xs text-ink-2">
          Google behöver godkänna att Hilltop läser rumskatalogen (kräver Workspace-admin).{" "}
          <a href="/api/google/connect?rum=1" className="text-primary hover:underline">
            Godkänn hos Google
          </a>
        </p>
      )}
      {msg && <p className={`mt-1 text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</p>}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Claude
// ---------------------------------------------------------------------------

function ClaudeCard({ status, connected, children }: { status: ClaudeConnectionStatus; connected: boolean; children: ReactNode }) {
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const connect = () =>
    startTransition(async () => {
      const res = await createApiToken("Claude");
      if (res.error || !res.token) return setError(res.error ?? "Kopplingen kunde inte skapas.");
      setError(null);
      setCopied(false);
      setUrl(`${window.location.origin}/api/mcp?token=${res.token}`);
      setDone(true);
    });

  const action =
    status !== "ready" ? (
      <Unavailable />
    ) : connected ? (
      <Disconnect action={deleteAllApiTokens} onDone={() => { setUrl(null); setDone(false); }} />
    ) : (
      <button type="button" disabled={pending} onClick={connect} className={primary}>
        {pending ? "Kopplar…" : "Koppla"}
      </button>
    );

  return (
    <Card icon={<Sparkles size={18} />} name="Claude" action={action} grouped>
      {(url || error) && (
        <li className="border-y border-line bg-subtle px-5 py-5">
          {error && <Notice tone="error">{error}</Notice>}
          {url && (
            <>
              {done && (
                <div className="mb-5">
                  <Notice tone="success">Claude är nu kopplat.</Notice>
                </div>
              )}
              <p className="text-sm font-medium">Klistra in adressen i Claude → Inställningar → Connectors</p>
              <p className="text-xs text-muted">Visas bara nu och innehåller din nyckel – dela den inte.</p>
              <div className="mt-4 flex items-center gap-2">
                <input
                  readOnly
                  value={url}
                  aria-label="Adress till Claude"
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
                      setError("Kunde inte kopiera – markera adressen och kopiera själv.");
                    }
                  }}
                  className={`${primary} flex items-center gap-1.5`}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? "Kopierad" : "Kopiera"}
                </button>
              </div>
            </>
          )}
        </li>
      )}
      {children}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Slack (admin)
// ---------------------------------------------------------------------------

function SlackCard({ intake, locale }: { intake: AiIntakeSettingsProps; locale: Locale }) {
  const slack = intake.slack!;
  const connection = slack.connection;
  const [on, setOn] = useState(slack.enabled);
  const [project, setProject] = useState(connection?.projectId ?? "");
  const [tokenOpen, setTokenOpen] = useState(false);
  const [token, setToken] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, startTransition] = useTransition();

  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    startTransition(async () => {
      const res = await fn();
      setMsg(res.error ? { text: res.error } : null);
      if (!res.error) after?.();
    });

  const action = intake.demo ? (
    <Unavailable />
  ) : connection ? (
    connection.connectedByMe ? <Disconnect action={disconnectSlack} /> : null
  ) : slack.oauthReady ? (
    <a href="/api/slack/oauth" className={primary}>
      Koppla
    </a>
  ) : (
    <button type="button" onClick={() => setTokenOpen(!tokenOpen)} className={primary}>
      Koppla
    </button>
  );

  return (
    <Card icon={<Hash size={18} />} name="Slack" action={action}>
      {tokenOpen && !connection && (
        <li className="bg-subtle px-5 py-3">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => saveSlackBotToken(token), () => {
                setToken("");
                setTokenOpen(false);
                setMsg({ text: "Slack är nu kopplat.", ok: true });
              });
            }}
          >
            <input
              type="password"
              autoFocus
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Slack-appens bot-token (xoxb-…)"
              aria-label="Slack-appens bot-token"
              autoComplete="off"
              className="min-w-56 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary"
            />
            <button type="submit" disabled={!token.trim() || pending} className={primary}>
              Spara
            </button>
          </form>
        </li>
      )}
      {msg && (
        <li className="px-5 py-2">
          <p role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</p>
        </li>
      )}
      <Toggle
        label={t(locale, "Claude skapar ärenden från Slack")}
        hint={t(locale, "Claude läser meddelanden där appen är inbjuden och gör ärenden av uppgifter.")}
        reason={
          intake.missing.anthropic
            ? t(locale, "Inte uppsatt än – nycklar saknas.")
            : !connection
              ? t(locale, "Koppla Slack för att slå på.")
              : !connection.connectedByMe
                ? t(locale, "Bara den som kopplade Slack kan ändra.")
                : null
        }
        on={on}
        onChange={(next) => {
          setOn(next);
          run(() => saveAiIntake({ slack: next }));
        }}
      >
        <span className="text-ink-2">Claude väljer projekt. Om osäker:</span>
        <FilterMenu
          label="Projekt när Claude är osäker (Slack)"
          allLabel="Samma som mejl"
          options={intake.projects}
          value={project}
          searchPlaceholder="Sök projekt…"
          onChange={(v) => {
            setProject(v);
            run(() => setSlackProject(v || null));
          }}
        />
      </Toggle>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Logg
// ---------------------------------------------------------------------------

const DECISIONS: Record<string, string> = {
  created: "Ärende skapat",
  duplicate: "Fanns redan",
  ignored: "Inget ärende",
  no_project: "Inget projekt hittat",
  error: "Gick inte",
  processing: "Pågår",
};

function IntakeLog({ recent, tr }: { recent: AiIntakeSettingsProps["recent"]; tr: (s: string) => string }) {
  if (recent.length === 0) return null;
  return (
    <li className="mt-2 border-t border-line px-5 pt-3 pb-1">
      <details>
        <summary className="cursor-pointer text-sm text-muted hover:text-ink">{tr("Senast bedömt av Claude")}</summary>
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
          {recent.map((r) => (
            <li key={r.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
              <span className="mt-0.5 shrink-0 text-muted" aria-label={r.source === "gmail" ? "Gmail" : "Slack"}>
                {r.source === "gmail" ? <Mail size={14} /> : <Hash size={14} />}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink-2">{r.summary ?? tr("(utan ämne)")}</span>
              <span className="shrink-0 rounded bg-subtle px-1.5 py-0.5 text-xs text-muted">
                {tr(DECISIONS[r.decision ?? ""] ?? r.decision ?? "–")}
                {r.taskKey ? ` · ${r.taskKey}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}
