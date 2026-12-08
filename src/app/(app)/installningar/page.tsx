import { LinkDot } from "@/components/Spinner";
import { Suspense } from "react";
import { SettingsSkeleton } from "@/components/Skeletons";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getGoogleAccessToken, getGoogleConnection, getGoogleScopes, GOOGLE_SCOPES, googleConfigured } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getDailyHours, getEmailPrefs, getNotifyPrefs, getReminderSettings } from "@/lib/settings";
import { getClaudeConnection } from "@/lib/mcp/tokens";
import { Integrations as IntegrationList, type GoogleStatus } from "./Integrations";
import { NotifySettings } from "./NotifySettings";
import { EmailSettings } from "./EmailSettings";
import { InboxSettings } from "./InboxSettings";
import { getOff } from "@/lib/data/inbox";
import { ReminderSettings } from "./ReminderSettings";
import { DesignSettings } from "./DesignSettings";
import { ProfileSettings } from "./ProfileSettings";
import { getCurrentProfile } from "@/lib/auth";
import { getMyBirthday } from "@/lib/data/birthday";
import { getLocale } from "@/lib/locale";
import { t as tr, type Locale } from "@/lib/i18n";
import { LanguageSettings } from "./LanguageSettings";

export const metadata = { title: "Profilinställningar · Hilltop" };

const MESSAGES: Record<string, { text: string; ok?: boolean }> = {
  kopplad: { text: "Google är nu kopplat.", ok: true },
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
      <Suspense fallback={<SettingsSkeleton />}>
        <Settings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Settings({ searchParams }: Pick<PageProps<"/installningar">, "searchParams">) {
  const [params, locale] = await Promise.all([searchParams, getLocale()]);
  const tabs = TABS;
  const google = typeof params.google === "string" ? params.google : undefined;
  // Tillbaka från Google: visa Integrationer, annars Min profil
  const tab: TabKey = tabs.find((t) => t.key === params.flik)?.key ?? (google ? "integrationer" : "profil");

  return (
    <div>
      <PageHeader title={tr(locale, "Profilinställningar")} />
      <nav aria-label={tr(locale, "Profilinställningar")} className="mb-10 flex gap-6 overflow-x-auto border-b border-line">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === "profil" ? "/installningar" : `/installningar?flik=${t.key}`}
            aria-current={t.key === tab ? "page" : undefined}
            className={`-mb-px rounded-none inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-[3px] pb-3 text-sm transition-colors ${
              t.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {tr(locale, t.label)}
            <LinkDot />
          </Link>
        ))}
      </nav>

      {tab === "profil" && <Profile locale={locale} />}
      {tab === "integrationer" && <Integrations google={google} locale={locale} />}
      {tab === "notiser" && <Notifications locale={locale} />}
      {tab === "design" && <DesignSettings />}
    </div>
  );
}

async function Profile({ locale }: { locale: Locale }) {
  const [profile, birthday] = await Promise.all([getCurrentProfile(), getMyBirthday()]);
  if (!profile) return null;
  return (
    <div className="space-y-10">
      <ProfileSettings
        userId={profile.id}
        name={profile.full_name}
        avatarUrl={profile.avatar_url ?? null}
        birthday={birthday}
        demo={!isSupabaseConfigured}
        locale={locale}
      />
      <LanguageSettings locale={locale} />
    </div>
  );
}

async function Notifications({ locale }: { locale: Locale }) {
  const [reminder, dailyHours, prefs, emailPrefs, claude, profile, inboxOff] = await Promise.all([
    getReminderSettings(),
    getDailyHours(),
    getNotifyPrefs(),
    getEmailPrefs(),
    getClaudeConnection(),
    getCurrentProfile(),
    getOff(),
  ]);
  const claudeConnected = claude.tokens.length > 0;
  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{tr(locale, "Notiser i Hilltop")}</h2>
      <div className="mb-10 mt-3">
        <NotifySettings prefs={prefs} locale={locale} claudeConnected={claudeConnected} isAdmin={profile?.role === "admin"} />
      </div>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{tr(locale, "Visa i Inbox")}</h2>
      <div className="mb-10 mt-3">
        <InboxSettings off={inboxOff} locale={locale} />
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

async function Integrations({ google, locale }: { google?: string; locale: Locale }) {
  const found = google ? MESSAGES[google] : undefined;
  const message = found ? { ...found, text: tr(locale, found.text) } : null;
  const [connection, claude] = await Promise.all([getGoogleConnection(), getClaudeConnection()]);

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
      google={googleStatus}
      claude={{ status: claude.status, connected: claude.tokens.length > 0 }}
      locale={locale}
    />
  );
}
