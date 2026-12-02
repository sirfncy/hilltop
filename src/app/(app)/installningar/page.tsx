import { Suspense } from "react";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getGoogleConnection, googleConfigured } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { getDailyHours, getReminderSettings } from "@/lib/settings";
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

      {tab === "integrationer" && <Integrations google={google} />}
      {tab === "notiser" && <Notifications />}
      {tab === "admin" && <AdminSettings />}
    </div>
  );
}

async function Notifications() {
  const [reminder, dailyHours] = await Promise.all([getReminderSettings(), getDailyHours()]);
  return (
    <section>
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

async function Integrations({ google }: { google?: string }) {
  const message = google ? MESSAGES[google] : undefined;
  const connection = await getGoogleConnection();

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
          <h3 className="font-medium">Google Kalender</h3>
          <p className="mt-0.5 text-sm text-muted">
            {connection
              ? `Kopplad till ${connection.google_email ?? "ditt Google-konto"} sedan ${new Date(connection.connected_at).toLocaleDateString("sv-SE", { day: "numeric", month: "long" })}.`
              : "Visa dina möten i veckoplanen. Hilltop läser bara – ingenting ändras i din kalender."}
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
    </section>
  );
}
