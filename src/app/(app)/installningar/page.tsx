import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getGoogleAccessToken, getGoogleConnection, getGoogleScopes, GOOGLE_SCOPES, googleConfigured } from "@/lib/google";
import { getFeaturePrefs } from "@/lib/integrations";
import { getRoomSyncStatus } from "@/lib/data/rooms";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { getDailyHours, getNotifyPrefs, getReminderSettings } from "@/lib/settings";
import { getClaudeConnection } from "@/lib/mcp/tokens";
import { getAiIntakeSettings } from "@/lib/intake/settings";
import { Integrations as IntegrationList, type GoogleStatus } from "./Integrations";
import { NotifySettings } from "./NotifySettings";
import { DailyHoursSetting } from "./DailyHoursSetting";
import { ReminderSettings } from "./ReminderSettings";

export const metadata = { title: "Inställningar · Hilltop" };

const MESSAGES: Record<string, { text: string; ok?: boolean }> = {
  kopplad: { text: "Google Kalender är kopplad. Dina möten syns nu i veckoplanen.", ok: true },
  avbrutet: { text: "Kopplingen avbröts. Inget har sparats." },
  "saknar-kalender": { text: "Hilltop fick inte läsa kalendern. Försök igen och kryssa i rutan för kalendern hos Google." },
  "saknar-nycklar": { text: "Google-kopplingen är inte uppsatt än (nycklar saknas i .env.local)." },
  fel: { text: "Något gick fel vid kopplingen. Försök igen." },
  "rum-hamtade": { text: "Mötesrummen är hämtade från Google och uppdateras automatiskt varje dygn.", ok: true },
  "rum-behorighet": {
    text: "Google gav inte tillgång till rummen. Det krävs ett konto som är admin i Google Workspace och att Admin SDK API är påslaget i Google Cloud.",
  },
  "rum-fel": { text: "Rummen kunde inte hämtas från Google. Försök igen." },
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
      {tab === "admin" && <AdminSettings />}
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

async function AdminSettings() {
  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">Tidrapportering</h2>
      <div className="mt-3">
        <DailyHoursSetting hours={await getDailyHours()} />
      </div>
    </section>
  );
}

async function Integrations({ google, slack }: { google?: string; slack?: string }) {
  const message = (google ? MESSAGES[google] : slack ? SLACK_MESSAGES[slack] : undefined) ?? null;
  const [connection, claude, intake, prefs, rooms] = await Promise.all([
    getGoogleConnection(),
    getClaudeConnection(),
    getAiIntakeSettings(),
    getFeaturePrefs(),
    getRoomSyncStatus(),
  ]);

  // Saknar kopplingen någon av rättigheterna vi ber om nu? Då behöver man koppla om.
  let googleStatus: GoogleStatus = !isSupabaseConfigured || !googleConfigured ? "unavailable" : connection ? "connected" : "disconnected";
  if (connection && googleConfigured) {
    const token = await getGoogleAccessToken();
    const scopes = token ? await getGoogleScopes(token) : [];
    if (GOOGLE_SCOPES.some((s) => s.startsWith("https://") && !scopes.includes(s))) googleStatus = "reconnect";
  }

  return (
    <IntegrationList
      message={message}
      prefs={prefs}
      google={googleStatus}
      claude={{ status: claude.status, connected: claude.tokens.length > 0 }}
      intake={intake}
      rooms={intake.isAdmin ? rooms : null}
    />
  );
}
