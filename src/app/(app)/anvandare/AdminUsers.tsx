"use client";

import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { Segmented } from "@/components/Segmented";
import { useState, useTransition } from "react";
import { ChevronRight, Search, Trash2, X } from "lucide-react";
import { UserPanel } from "./UserPanel";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Avatar } from "@/components/AssigneeMenu";
import { deleteUser, revokeInvite, setUserActive, setUserRole } from "@/lib/actions/users";
import type { AdminUser } from "@/lib/settings";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { clockInTz, formatInTz } from "@/lib/timezone";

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

/** Samma kolumner i rubrikraden och raderna, så att allt linjerar */
const ROW = "flex items-center gap-3 px-4 sm:gap-4 sm:px-5";
const COL = {
  seen: "hidden w-32 shrink-0 md:block",
  type: "hidden w-20 shrink-0 sm:block",
  role: "w-28 shrink-0 sm:w-32",
  trail: "w-8 shrink-0",
} as const;

const sub = (u: AdminUser) => [u.email, u.company].filter(Boolean).join(" · ");

/** Fliken Användare: alla som har konto – roll, profilbild och ta bort. */
export function UserList({ users, meId }: { users: AdminUser[]; meId: string | null }) {
  const tz = useTimeZone();
  const tr = useT();
  const locale = dateLocale(useLocale());
  const { error, pending, run } = useRun();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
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

      <div className={`rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        <div aria-hidden className={`${ROW} rounded-t-xl border-b border-line bg-subtle/50 py-2 text-xs font-medium text-muted`}>
          <span className="min-w-0 flex-1">{tr("Namn")}</span>
          <span className={COL.seen}>{tr("Senast aktiv")}</span>
          <span className={COL.type}>{tr("Typ")}</span>
          <span className={COL.role}>{tr("Roll")}</span>
          <span className={COL.trail} />
        </div>
        <ul className="divide-y divide-line">
          {active.length === 0 && <li className="px-5 py-3 text-sm text-muted">{q || type !== "alla" ? tr("Inga träffar.") : tr("Inga användare.")}</li>}
          {active.map((u) => {
            const name = u.full_name ?? u.email ?? "";
            const me = u.id === meId;
            return (
              <li key={u.id}>
                <div className={`${ROW} py-2.5`}>
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <AvatarUpload userId={u.id} name={name} src={u.avatar_url} />
                    {/* Klick på personen öppnar panelen: detaljer och vilka menyval personen ser */}
                    <button
                      type="button"
                      onClick={() => setOpenId(u.id)}
                      aria-label={tr("Öppna {name}", { name })}
                      className="group/name -my-1 -ml-1.5 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-subtle"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm">
                          {name}
                          {me && <span className="text-muted"> ({tr("du")})</span>}
                          {u.user_type !== "kund" && u.hidden_nav.length > 0 && (
                            <span className="ml-2 rounded-full bg-subtle px-1.5 py-0.5 text-[11px] text-muted group-hover/name:bg-surface">
                              {tr("Anpassad meny")}
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-muted">{sub(u)}</span>
                      </span>
                      <ChevronRight size={14} className="ml-auto shrink-0 text-muted opacity-0 transition-opacity group-hover/name:opacity-100" aria-hidden />
                    </button>
                  </span>
                  <span className={`${COL.seen} text-xs tabular-nums text-muted`}>
                    {u.last_sign_in_at ? lastSeen(u.last_sign_in_at, tz, locale) : tr("Aldrig")}
                  </span>
                  <span className={COL.type}>
                    <span className="rounded-full bg-subtle px-2 py-0.5 text-xs text-muted">{u.user_type === "kund" ? tr("Kund") : tr("Anställd")}</span>
                  </span>
                  <span className={COL.role}>
                    {me ? (
                      <span className="block px-2 text-sm">{u.role === "admin" ? tr("Admin") : tr("Användare")}</span>
                    ) : (
                      <select
                        value={u.role === "admin" ? "admin" : "medarbetare"}
                        onChange={(e) => run(() => setUserRole(u.id, e.target.value as "admin" | "medarbetare"))}
                        aria-label={tr("Roll för {name}", { name })}
                        className="h-8 w-full rounded-md border border-line bg-surface pl-2 text-sm outline-none focus:border-primary"
                      >
                        <option value="medarbetare">{tr("Användare")}</option>
                        <option value="admin">{tr("Admin")}</option>
                      </select>
                    )}
                  </span>
                  <span className={COL.trail}>
                    {!me && (
                      <button
                        type="button"
                        onClick={() => setConfirming(confirming === u.id ? null : u.id)}
                        aria-label={tr("Ta bort {name}", { name })}
                        title={tr("Ta bort")}
                        className={`grid size-8 place-items-center rounded-md hover:bg-subtle hover:text-alert ${confirming === u.id ? "bg-subtle text-alert" : "text-muted"}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </span>
                </div>
                {confirming === u.id && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-line bg-subtle/50 px-5 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 text-muted">{tr("Inloggningen raderas. Det personen gjort behålls, anonymiserat.")}</span>
                    <button type="button" onClick={() => setConfirming(null)} className="rounded-md px-2.5 py-1 text-muted hover:bg-subtle hover:text-ink">
                      {tr("Avbryt")}
                    </button>
                    <button type="button" autoFocus onClick={() => (setConfirming(null), run(() => deleteUser(u.id)))} className="rounded-md px-2.5 py-1 font-medium text-alert hover:bg-subtle">
                      {tr("Ta bort {name}", { name })}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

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

      {openId &&
        (() => {
          const u = users.find((x) => x.id === openId);
          return u ? <UserPanel key={u.id} user={u} meId={meId} onClose={() => setOpenId(null)} /> : null;
        })()}
    </div>
  );
}

const lastSeen = (iso: string, tz: string, locale: string) =>
  formatInTz(iso, tz, { day: "numeric", month: "short" }, locale) + ` ${clockInTz(iso, tz)}`;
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
      <div className={`rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        <div aria-hidden className={`${ROW} rounded-t-xl border-b border-line bg-subtle/50 py-2 text-xs font-medium text-muted`}>
          <span className="min-w-0 flex-1">{tr("Namn")}</span>
          <span className={COL.seen}>{tr("Inbjuden")}</span>
          <span className={COL.type}>{tr("Typ")}</span>
          <span className={COL.role}>{tr("Roll")}</span>
          <span className={COL.trail} />
        </div>
        <ul className="divide-y divide-line">
          {users.length === 0 && <li className="px-5 py-3 text-sm text-muted">{tr("Inga väntande inbjudningar.")}</li>}
          {users.map((u) => {
            const name = u.full_name ?? u.email ?? "";
            return (
              <li key={u.id}>
                <div className={`${ROW} py-2.5`}>
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={name} size="md" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm">{name}</span>
                      <span className="block truncate text-xs text-muted">{sub(u)}</span>
                    </span>
                  </span>
                  <span className={`${COL.seen} text-xs tabular-nums text-muted`}>{date(u.invited_at, tz, locale)}</span>
                  <span className={COL.type}>
                    <span className="rounded-full bg-subtle px-2 py-0.5 text-xs text-muted">{u.user_type === "kund" ? tr("Kund") : tr("Anställd")}</span>
                  </span>
                  <span className={`${COL.role} px-2 text-sm`}>{u.role === "admin" ? tr("Admin") : tr("Användare")}</span>
                  <span className={COL.trail}>
                    <button
                      type="button"
                      onClick={() => setConfirming(confirming === u.id ? null : u.id)}
                      aria-label={tr("Dra tillbaka")}
                      title={tr("Dra tillbaka")}
                      className={`grid size-8 place-items-center rounded-md hover:bg-subtle hover:text-alert ${confirming === u.id ? "bg-subtle text-alert" : "text-muted"}`}
                    >
                      <X size={15} />
                    </button>
                  </span>
                </div>
                {confirming === u.id && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-line bg-subtle/50 px-5 py-2.5 text-sm">
                    <span className="min-w-0 flex-1 text-muted">{tr("Inbjudan slutar gälla och personen kan inte logga in.")}</span>
                    <button type="button" onClick={() => setConfirming(null)} className="rounded-md px-2.5 py-1 text-muted hover:bg-subtle hover:text-ink">
                      {tr("Avbryt")}
                    </button>
                    <button type="button" autoFocus onClick={() => (setConfirming(null), run(() => revokeInvite(u.id)))} className="rounded-md px-2.5 py-1 font-medium text-alert hover:bg-subtle">
                      {tr("Dra tillbaka")}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
