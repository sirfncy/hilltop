import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CloudDecoration } from "@/components/CloudDecoration";
import { Notice } from "@/components/Notice";
import { getLocale } from "@/lib/locale";
import { t } from "@/lib/i18n";
import { getClient, isAllowedRedirectUri } from "@/lib/mcp/oauth";
import { serviceConfigured } from "@/lib/supabase/service";
import { createClient } from "@/lib/supabase/server";
import { decide } from "./actions";

export const metadata = { title: "Koppla Claude · Hilltop" };

type Params = Record<string, string | string[] | undefined>;

export default function AuthorizePage({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <div className="relative grid h-full place-items-center overflow-hidden bg-login-bg p-6">
      <CloudDecoration className="pointer-events-none absolute bottom-0 right-[-8%] z-0 w-[120vw] text-login-wave" />
      <div className="relative z-10 w-full max-w-[420px]">
        <h1 className="mb-8 text-center font-display text-5xl font-bold tracking-tight text-login-title">Hilltop</h1>
        <div className="rounded-2xl bg-surface p-8 shadow-float sm:p-10">
          <Suspense>
            <Consent searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

async function Consent({ searchParams }: { searchParams: Promise<Params> }) {
  await connection();
  const locale = await getLocale();
  const params = await searchParams;
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");

  const client = serviceConfigured ? await getClient(one("client_id")) : null;
  const valid =
    client &&
    one("response_type") === "code" &&
    one("code_challenge") &&
    one("code_challenge_method") === "S256" &&
    client.redirect_uris.includes(one("redirect_uri")) &&
    isAllowedRedirectUri(one("redirect_uri"));
  if (!valid) {
    return <Notice tone="error">{t(locale, "Länken till kopplingen är ogiltig. Börja om från Claude.")}</Notice>;
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === "string"));
    redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${qs}`)}`);
  }

  const returnHost = new URL(one("redirect_uri")).host;
  const hidden = ["client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state"];
  return (
    <form action={decide}>
      {hidden.map((k) => (
        <input key={k} type="hidden" name={k} value={one(k)} />
      ))}
      <h2 className="text-lg font-semibold">{t(locale, "Koppla Claude till Hilltop")}</h2>
      <p className="mt-2 text-sm text-ink-2">
        {t(locale, "Du är inloggad som")} <span className="font-medium text-ink">{data.user.email}</span>.{" "}
        {t(locale, "Claude får se dina projekt och ärenden, rapportera din tid och flytta ärenden – med samma rättigheter som du har i Hilltop.")}
      </p>
      <div className="mt-4 rounded-lg border border-line bg-subtle p-3 text-sm">
        <p>
          {t(locale, "Appen")} <span className="font-medium text-ink">{client.client_name}</span> {t(locale, "ber om åtkomst.")}
        </p>
        <p className="mt-1 text-muted">
          {t(locale, "Du skickas tillbaka till")} <span className="font-mono text-ink">{returnHost}</span>
        </p>
      </div>
      <p className="mt-3 text-xs text-muted">{t(locale, "Godkänn bara om du själv startade kopplingen från Claude. Kommer länken från någon annan: tryck Avbryt.")}</p>
      <p className="mt-2 text-xs text-muted">{t(locale, "Du kan när som helst koppla från under Profilinställningar i Hilltop.")}</p>
      <div className="mt-6 flex gap-3">
        <button
          name="decision"
          value="allow"
          className="flex-1 rounded-lg bg-primary py-2.5 font-medium text-on-primary transition-colors hover:bg-primary-hover"
        >
          {t(locale, "Tillåt")}
        </button>
        <button
          name="decision"
          value="deny"
          className="flex-1 rounded-lg border border-line-strong bg-surface py-2.5 font-medium text-ink transition-colors hover:bg-subtle"
        >
          {t(locale, "Avbryt")}
        </button>
      </div>
    </form>
  );
}
