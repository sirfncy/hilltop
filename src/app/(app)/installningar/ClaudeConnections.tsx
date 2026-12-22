"use client";

import { useEffect, useState, useTransition } from "react";
import { Notice } from "@/components/Notice";
import { useLocale, useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { deleteAllApiTokens, deleteApiToken } from "@/lib/actions/apiTokens";
import { dateLocale } from "@/lib/i18n";
import type { ClaudeConnectionInfo } from "@/lib/mcp/tokens";
import { safeAction } from "@/lib/safeAction";
import { formatInTz } from "@/lib/timezone";

const btn = "h-[34px] shrink-0 rounded-lg border px-3 text-sm font-medium transition-colors disabled:opacity-50";

/** Claude-appar som är kopplade till ditt konto. Varje rad kopplas från med två klick. */
export function ClaudeConnections({ connections }: { connections: ClaudeConnectionInfo[] }) {
  const tr = useT();
  const locale = useLocale();
  const tz = useTimeZone();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Bekräftelsen släpper av sig själv om man ångrar sig
  useEffect(() => {
    if (!confirm) return;
    const timer = setTimeout(() => setConfirm(null), 4000);
    return () => clearTimeout(timer);
  }, [confirm]);

  const day = (iso: string) => formatInTz(iso, tz, { day: "numeric", month: "short", year: "numeric" }, dateLocale(locale));
  const disconnect = (id: string) => {
    if (confirm !== id) return setConfirm(id);
    setConfirm(null);
    setError(null);
    start(async () => {
      const res = await safeAction(id === "alla" ? deleteAllApiTokens() : deleteApiToken(id));
      if (res.error) setError(res.error);
    });
  };
  const button = (id: string, label: string) => (
    <button
      type="button"
      disabled={pending}
      onClick={() => disconnect(id)}
      className={`${btn} ${confirm === id ? "border-alert text-alert" : "border-line-strong bg-surface text-ink hover:bg-subtle"}`}
    >
      {confirm === id ? tr("Klicka igen för att koppla från") : label}
    </button>
  );

  return (
    <section className="max-w-xl">
      <h2 className="text-sm font-medium text-ink">{tr("Kopplingar till Claude")}</h2>
      <p className="mt-1 text-sm text-muted">
        {tr("Här är de Claude-appar som kommer åt Hilltop som du. Koppla från dem du inte känner igen eller inte använder.")}
      </p>
      <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-surface">
        {connections.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{c.name}</p>
              <p className="text-xs text-muted">
                {tr("Kopplad {date}", { date: day(c.created_at) })} · {c.last_used_at ? tr("senast använd {date}", { date: day(c.last_used_at) }) : tr("aldrig använd")}
              </p>
            </div>
            {button(c.id, tr("Koppla från"))}
          </li>
        ))}
      </ul>
      {connections.length > 1 && <div className="mt-3">{button("alla", tr("Koppla från alla"))}</div>}
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </section>
  );
}
