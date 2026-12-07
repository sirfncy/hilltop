import { Suspense } from "react";
import { ListSkeleton } from "@/components/Skeletons";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getGoogleAccessToken, getGoogleConnection, getGoogleScopes, GOOGLE_SCOPES, googleConfigured } from "@/lib/google";
import { getFeaturePrefs } from "@/lib/integrations";
import { getRoomSyncStatus } from "@/lib/data/rooms";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getDailyHours, getEmailPrefs, getNotifyPrefs, getReminderSettings } from "@/lib/settings";
import { postmarkConfigured } from "@/lib/email/postmark";
import { getClaudeConnection } from "@/lib/mcp/tokens";
import { getAiIntakeSettings } from "@/lib/intake/settings";
import { Integrations as IntegrationList, type GoogleStatus } from "./Integrations";
import { NotifySettings } from "./NotifySettings";
import { EmailSettings } from "./EmailSettings";
import { ReminderSettings } from "./ReminderSettings";
import { DesignSettings } from "./DesignSettings";
import { ProfileSettings } from "./ProfileSettings";
import { getCurrentProfile } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { t as tr, type Locale } from "@/lib/i18n";
import { LanguageSettings } from "./LanguageSettings";

export const metadata = { title: "Profilinställningar · Hilltop" };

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
  { key: "profil", label: "Min profil" },
  { key: "integrationer", label: "Integrationer" },
  { key: "notiser", label: "Notiser" },
  { key: "design", label: "Design" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function Page({ searchParams }: PageProps<"/installningar">) {
  return (
    <div className="page">
      <Suspense fallback={<><PageHeader title="Profilinställningar" /><ListSkeleton header={false} rows={4} /></>}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Settings({ searchParams }: Pick<PageProps<"/installningar">, "searchParams">) {
  const [params, locale] = await Promise.all([searchParams, getLocale()]);
  const tabs = TABS;
  const google = typeof params.google === "string" ? params.google : undefined;
  const slack = typeof params.slack === "string" ? params.slack : undefined;
  // Tillbaka från Google/Slack: visa Integrationer, annars Min profil
  const tab: TabKey = tabs.find((t) => t.key === params.flik)?.key ?? (google || slack ? "integrationer" : "profil");

  return (
    <div>
      <PageHeader title={tr(locale, "Profilinställningar")} />
      <nav aria-label={tr(locale, "Profilinställningar")} className="mb-10 flex gap-6 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === "profil" ? "/installningar" : `/installningar?flik=${t.key}`}
            aria-current={t.key === tab ? "page" : undefined}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 pb-3 text-sm transition-colors ${
              t.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {tr(locale, t.label)}
          </Link>
        ))}
      </nav>

      {tab === "profil" && <Profile locale={locale} />}
      {tab === "integrationer" && <Integrations google={google} slack={slack} locale={locale} />}
      {tab === "notiser" && <Notifications locale={locale} />}
      {tab === "design" && <DesignSettings />}
    </div>
  );
}

async function Profile({ locale }: { locale: Locale }) {
  const profile = await getCurrentProfile();
  if (!profile) return null;
  return (
    <div className="space-y-10">
      <ProfileSettings
        userId={profile.id}
        name={profile.full_name}
        avatarUrl={profile.avatar_url ?? null}
        demo={!isSupabaseConfigured}
        locale={locale}
      />
      <LanguageSettings locale={locale} />
    </div>
  );
}

async function Notifications({ locale }: { locale: Locale }) {
  const [reminder, dailyHours, prefs, emailPrefs, claude, intake, profile] = await Promise.all([
    getReminderSettings(),
    getDailyHours(),
    getNotifyPrefs(),
    getEmailPrefs(),
    getClaudeConnection(),
    getAiIntakeSettings(),
    getCurrentProfile(),
  ]);
  const claudeConnected = claude.tokens.length > 0 || intake.gmail.enabled;
  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{tr(locale, "Notiser i Hilltop")}</h2>
      <div className="mb-10 mt-3">
        <NotifySettings prefs={prefs} locale={locale} claudeConnected={claudeConnected} isAdmin={profile?.role === "admin"} />
      </div>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{tr(locale, "Mejl")}</h2>
      <div className="mb-10 mt-3">
        <EmailSettings enabled={emailPrefs.enabled} types={emailPrefs.types} locale={locale} />
      </div>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{tr(locale, "Påminnelser")}</h2>
      <div className="mt-3">
        <ReminderSettings enabled={reminder.enabled} time={reminder.time} dailyHours={dailyHours} />
      </div>
    </section>
  );
}

async function Integrations({ google, slack, locale }: { google?: string; slack?: string; locale: Locale }) {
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
      postmark={postmarkConfigured}
      locale={locale}
    />
  );
}
