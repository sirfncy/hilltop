"use client";

import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { Segmented } from "@/components/Segmented";
import { useState, useTransition } from "react";
import { Search } from "lucide-react";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Avatar } from "@/components/AssigneeMenu";
import { deleteUser, revokeInvite, setUserActive, setUserRole, setWorkRole } from "@/lib/actions/users";
import type { AdminUser } from "@/lib/settings";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { clockInTz, formatInTz } from "@/lib/timezone";
import { WORK_ROLE_LABEL, WORK_ROLES } from "@/lib/workTypes";
import type { WorkRole } from "@/lib/types";

function useRun() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });
  return { error, pending, run };
}

const sub = (u: AdminUser) => [u.email, u.company].filter(Boolean).join(" · ");

/** Fliken Användare: alla som har konto – roll, profilbild och ta bort. */
export function UserList({ users, meId }: { users: AdminUser[]; meId: string | null }) {
  const tz = useTimeZone();
  const tr = useT();
  const locale = dateLocale(useLocale());
  const { error, pending, run } = useRun();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<"alla" | "anstalld" | "kund">("alla");
  const q = query.trim().toLowerCase();
  const active = users.filter(
    (u) =>
      u.active &&
      (type === "alla" || u.user_type === type) &&
      (!q || [u.full_name, u.email, u.company].some((v) => v?.toLowerCase().includes(q))),
  );
  const removed = users.filter((u) => !u.active);
  const filters = [
    { key: "alla", label: tr("Alla") },
    { key: "anstalld", label: tr("Anställda") },
    { key: "kund", label: tr("Kunder") },
  ] as const;

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr("Sök namn, e-post eller företag")}
            aria-label={tr("Sök användare")}
            className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm outline-none focus:border-primary"
          />
        </label>
        <Segmented
          label={tr("Typ av användare")}
          value={type}
          onChange={setType}
          options={filters.map((f) => ({ value: f.key, label: f.label }))}
        />
      </div>

      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {active.length === 0 && <li className="px-5 py-3 text-sm text-muted">{q || type !== "alla" ? tr("Inga träffar.") : tr("Inga användare.")}</li>}
        {active.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-5 py-2.5">
            <AvatarUpload userId={u.id} name={u.full_name ?? u.email} src={u.avatar_url} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                {u.full_name ?? u.email}
                {u.id === meId && <span className="text-muted"> ({tr("du")})</span>}
              </span>
              <span className="block truncate text-xs text-muted">{sub(u)}</span>
            </span>
            <span className="hidden shrink-0 text-xs text-muted sm:block">
              {u.last_sign_in_at ? tr("Senast inloggad {date}", { date: lastSeen(u.last_sign_in_at, tz, locale) }) : tr("Har inte loggat in")}
            </span>
            <span className="shrink-0 rounded-full bg-subtle px-2 py-0.5 text-xs text-muted">{u.user_type === "kund" ? tr("Kund") : tr("Anställd")}</span>
            {u.user_type !== "kund" && (
              <select
                value={WORK_ROLES.includes(u.work_role as WorkRole) ? u.work_role! : ""}
                onChange={(e) => run(() => setWorkRole(u.id, e.target.value as WorkRole))}
                aria-label={tr("Arbetsroll för {name}", { name: u.full_name ?? u.email ?? "" })}
                className="rounded-md border border-line bg-surface py-1 pl-2 text-sm"
              >
                <option value="" disabled>{tr("Arbetsroll")}</option>
                {WORK_ROLES.map((r) => (
                  <option key={r} value={r}>{tr(WORK_ROLE_LABEL[r])}</option>
                ))}
              </select>
            )}
            <select
              value={u.role === "admin" ? "admin" : "medarbetare"}
              disabled={u.id === meId}
              onChange={(e) => run(() => setUserRole(u.id, e.target.value as "admin" | "medarbetare"))}
              aria-label={tr("Roll för {name}", { name: u.full_name ?? u.email ?? "" })}
              className="rounded-md border border-line bg-surface py-1 pl-2 text-sm disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink disabled:border-transparent"
            >
              <option value="medarbetare">{tr("Användare")}</option>
              <option value="admin">{tr("Admin")}</option>
            </select>
            {u.id !== meId &&
              (confirming === u.id ? (
                <span className="flex items-center gap-2 text-xs">
                  <span className="max-w-[220px] text-muted">{tr("Inloggningen raderas. Det personen gjort behålls, anonymiserat.")}</span>
                  <button type="button" onClick={() => (setConfirming(null), run(() => deleteUser(u.id)))} className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle">
                    {tr("Ta bort")}
                  </button>
                  <button type="button" onClick={() => setConfirming(null)} className="rounded-md px-2 py-1 text-muted hover:bg-subtle">
                    {tr("Avbryt")}
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirming(u.id)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-alert">
                  {tr("Ta bort")}
                </button>
              ))}
          </li>
        ))}
      </ul>

      {removed.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">{tr("Borttagna ({n})", { n: removed.length })}</summary>
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-surface">
            {removed.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-5 py-2 text-muted">
                <span className="min-w-0 flex-1 truncate">{u.full_name ?? u.email}</span>
                <button type="button" onClick={() => run(() => setUserActive(u.id, true))} className="rounded-md px-2 py-1 text-xs hover:bg-subtle hover:text-ink">
                  {tr("Återställ")}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const lastSeen = (iso: string, tz: string, locale: string) =>
  formatInTz(iso, tz, { day: "numeric", month: "short", year: "numeric" }, locale) + ` ${clockInTz(iso, tz)}`;
const date = (iso: string | null, tz: string, locale: string) => (iso ? formatInTz(iso, tz, { day: "numeric", month: "short" }, locale) : "");

/** Fliken Inbjudna: har fått en inbjudan men inte loggat in än. */
export function InvitedList({ users }: { users: AdminUser[] }) {
  const tz = useTimeZone();
  const tr = useT();
  const locale = dateLocale(useLocale());
  const { error, pending, run } = useRun();
  const [confirming, setConfirming] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {users.length === 0 && <li className="px-5 py-3 text-sm text-muted">{tr("Inga väntande inbjudningar.")}</li>}
        {users.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-5 py-2.5">
            <Avatar name={u.full_name ?? u.email} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{u.full_name ?? u.email}</span>
              <span className="block truncate text-xs text-muted">{sub(u)}</span>
            </span>
            <span className="shrink-0 text-xs text-muted">
              {u.role === "admin" ? `${tr("Admin")} · ` : ""}{tr("Inbjuden {date}", { date: date(u.invited_at, tz, locale) })}
            </span>
            {confirming === u.id ? (
              <span className="flex items-center gap-1 text-xs">
                <button type="button" onClick={() => (setConfirming(null), run(() => revokeInvite(u.id)))} className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle">
                  {tr("Dra tillbaka")}
                </button>
                <button type="button" onClick={() => setConfirming(null)} className="rounded-md px-2 py-1 text-muted hover:bg-subtle">
                  {tr("Avbryt")}
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirming(u.id)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-alert">
                {tr("Dra tillbaka")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
