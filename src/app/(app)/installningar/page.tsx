import { Suspense } from "react";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getGoogleConnection, googleConfigured } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { getAllUsers, getDailyHours, getNotifyPrefs, getReminderSettings } from "@/lib/settings";
import { getClaudeConnection } from "@/lib/mcp/tokens";
import { getAiIntakeSettings } from "@/lib/intake/settings";
import { serviceConfigured } from "@/lib/supabase/service";
import { AdminUsers } from "./AdminUsers";
import { AiIntakeSettings } from "./AiIntakeSettings";
import { ClaudeConnection } from "./ClaudeConnection";
import { NotifySettings } from "./NotifySettings";
import { DailyHoursSetting } from "./DailyHoursSetting";
import { DisconnectGoogle } from "./DisconnectGoogle";
import { ReminderSettings } from "./ReminderSettings";

export const metadata = { title: "Inställningar · Hilltop" };

const MESSAGES: Record<string, { text: string; ok?: boolean }> = {
  kopplad: { text: "Google Kalender är kopplad. Dina möten syns nu i veckoplanen.", ok: true },
  avbrutet: { text: "Kopplingen avbröts. Inget har sparats." },
  "saknar-kalender": { text: "Hilltop fick inte läsa kalendern. Försök igen och kryssa i rutan för kalendern hos Google." },
  "saknar-nycklar": { text: "Google-kopplingen är inte uppsatt än (nycklar saknas i .env.local)." },
  fel: { text: "Något gick fel vid kopplingen. Försök igen." },
};

const SLACK_MESSAGES: Record<string, { text: string; ok?: boolean }> = {
  kopplad: { text: "Slack är kopplat. Bjud in appen i kanalerna Claude ska läsa.", ok: true },
  avbrutet: { text: "Slack-kopplingen avbröts. Inget har sparats." },
  fel: { text: "Något gick fel vid Slack-kopplingen. Försök igen." },
  "saknar-nycklar": { text: "Slack är inte uppsatt än (SLACK_CLIENT_ID och SLACK_CLIENT_SECRET saknas)." },
  "bara-admin": { text: "Bara admin kan koppla Slack." },
};

const TABS = [
  { key: "integrationer", label: "Integrationer" },
  { key: "notiser", label: "Notiser" },
  { key: "admin", label: "Admin", adminOnly: true },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function Page({ searchParams }: PageProps<"/installningar">) {
  return (
    <div className="px-10 py-10">
      <PageHeader title="Inställningar" />
      <Suspense fallback={<div className="h-40 max-w-2xl animate-pulse rounded-xl bg-subtle" />}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Settings({ searchParams }: Pick<PageProps<"/installningar">, "searchParams">) {
  const [params, profile] = await Promise.all([searchParams, getCurrentProfile()]);
  const isAdmin = profile?.role === "admin";
  const tabs = TABS.filter((t) => !("adminOnly" in t) || isAdmin);
  const tab: TabKey = tabs.find((t) => t.key === params.flik)?.key ?? "integrationer";
  const google = typeof params.google === "string" ? params.google : undefined;
  const slack = typeof params.slack === "string" ? params.slack : undefined;

  return (
    <div className="max-w-2xl">
      <nav aria-label="Inställningar" className="mb-8 flex gap-6 border-b border-line">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === "integrationer" ? "/installningar" : `/installningar?flik=${t.key}`}
            aria-current={t.key === tab ? "page" : undefined}
            className={`-mb-px border-b-2 pb-2.5 text-sm transition-colors ${
              t.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "integrationer" && <Integrations google={google} slack={slack} />}
      {tab === "notiser" && <Notifications />}
      {tab === "admin" && <AdminSettings meId={profile?.id ?? null} />}
    </div>
  );
}

async function Notifications() {
  const [reminder, dailyHours, prefs] = await Promise.all([getReminderSettings(), getDailyHours(), getNotifyPrefs()]);
  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">Notiser i Hilltop</h2>
      <div className="mb-10 mt-3">
        <NotifySettings prefs={prefs} />
      </div>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">Påminnelser</h2>
      <div className="mt-3">
        <ReminderSettings enabled={reminder.enabled} time={reminder.time} dailyHours={dailyHours} />
      </div>
    </section>
  );
}

async function AdminSettings({ meId }: { meId: string | null }) {
  const users = await getAllUsers();
  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">Användare</h2>
      <div className="mb-10 mt-3">
        <AdminUsers users={users} meId={meId} canInvite={serviceConfigured} />
      </div>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">Tidrapportering</h2>
      <div className="mt-3">
        <DailyHoursSetting hours={await getDailyHours()} />
      </div>
    </section>
  );
}

async function Integrations({ google, slack }: { google?: string; slack?: string }) {
  const message = google ? MESSAGES[google] : slack ? SLACK_MESSAGES[slack] : undefined;
  const [connection, claude, intake] = await Promise.all([getGoogleConnection(), getClaudeConnection(), getAiIntakeSettings()]);

  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">Kalender</h2>

      {message && (
        <p
          role="status"
          className={`mt-3 rounded-md border px-3 py-2 text-sm ${message.ok ? "border-leaf-300 bg-leaf-100 text-leaf-900" : "border-line bg-surface text-ink-2"}`}
        >
          {message.text}
        </p>
      )}

      <div className="mt-3 flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
          <CalendarDays size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-medium">Google (Kalender och Gmail)</h3>
          <p className="mt-0.5 text-sm text-muted">
            {connection
              ? `Kopplad till ${connection.google_email ?? "ditt Google-konto"} sedan ${new Date(connection.connected_at).toLocaleDateString("sv-SE", { day: "numeric", month: "long" })}.`
              : "Visa dina möten i veckoplanen, skicka mötesinbjudningar och föreslå tid för möten."}
          </p>
          {!isSupabaseConfigured ? (
            <p className="mt-2 text-xs text-muted">Finns när Supabase är kopplat.</p>
          ) : !googleConfigured ? (
            <p className="mt-2 text-xs text-muted">
              Inte uppsatt än: lägg in GOOGLE_CLIENT_ID och GOOGLE_CLIENT_SECRET i .env.local (se GUIDE.md).
            </p>
          ) : null}
        </div>
        {isSupabaseConfigured && googleConfigured && (
          connection ? (
            <DisconnectGoogle />
          ) : (
            <a
              href="/api/google/connect"
              className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover"
            >
              Koppla
            </a>
          )
        )}
      </div>
      {connection && (
        <p className="mt-2 text-xs text-muted">
          Hilltop kan nu också skicka mötesinbjudningar och (om du slår på det nedan) läsa mejl. Kopplade du innan detta fanns?{" "}
          <a href="/api/google/connect" className="text-primary hover:underline">
            Koppla om
          </a>{" "}
          så att de nya rättigheterna kommer med.
        </p>
      )}

      <h2 className="mt-10 text-xs font-medium uppercase tracking-wider text-muted">Claude</h2>
      <div className="mt-3">
        <ClaudeConnection {...claude} />
      </div>

      <h2 className="mt-10 text-xs font-medium uppercase tracking-wider text-muted">Ärenden från mejl och Slack</h2>
      <div className="mt-3">
        <AiIntakeSettings {...intake} />
      </div>
    </section>
  );
}
