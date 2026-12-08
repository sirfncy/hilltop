"use client";

import { useState, useTransition } from "react";
import { Search } from "lucide-react";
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

const sub = (u: AdminUser) => [u.email, u.company].filter(Boolean).join(" · ");

/** Fliken Användare: alla som har konto – roll, profilbild och ta bort. */
export function UserList({ users, meId }: { users: AdminUser[]; meId: string | null }) {
  const tz = useTimeZone();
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
  const count = (t: "anstalld" | "kund") => users.filter((u) => u.active && u.user_type === t).length;
  const filters = [
    { key: "alla", label: "Alla", n: users.filter((u) => u.active).length },
    { key: "anstalld", label: "Anställda", n: count("anstalld") },
    { key: "kund", label: "Kunder", n: count("kund") },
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
            placeholder="Sök namn, e-post eller företag"
            aria-label="Sök användare"
            className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm outline-none focus:border-primary"
          />
        </label>
        <div role="radiogroup" aria-label="Typ av användare" className="flex gap-1 rounded-lg bg-subtle p-0.5">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              role="radio"
              aria-checked={type === f.key}
              onClick={() => setType(f.key)}
              className={`rounded-md px-3 py-1 text-sm transition-colors ${type === f.key ? "bg-surface font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {f.label} <span className="text-xs text-muted">{f.n}</span>
            </button>
          ))}
        </div>
      </div>

      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {active.length === 0 && <li className="px-5 py-3 text-sm text-muted">{q || type !== "alla" ? "Inga träffar." : "Inga användare."}</li>}
        {active.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-5 py-2.5">
            <AvatarUpload userId={u.id} name={u.full_name ?? u.email} src={u.avatar_url} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                {u.full_name ?? u.email}
                {u.id === meId && <span className="text-muted"> (du)</span>}
              </span>
              <span className="block truncate text-xs text-muted">{sub(u)}</span>
            </span>
            <span className="hidden shrink-0 text-xs text-muted sm:block">
              {u.last_sign_in_at ? `Senast inloggad ${lastSeen(u.last_sign_in_at, tz)}` : "Har inte loggat in"}
            </span>
            <span className="shrink-0 rounded-full bg-subtle px-2 py-0.5 text-xs text-muted">{u.user_type === "kund" ? "Kund" : "Anställd"}</span>
            <select
              value={u.role === "admin" ? "admin" : "medarbetare"}
              disabled={u.id === meId}
              onChange={(e) => run(() => setUserRole(u.id, e.target.value as "admin" | "medarbetare"))}
              aria-label={`Roll för ${u.full_name ?? u.email}`}
              className="rounded-md border border-line bg-surface py-1 pl-2 text-sm disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink disabled:border-transparent"
            >
              <option value="medarbetare">Användare</option>
              <option value="admin">Admin</option>
            </select>
            {u.id !== meId &&
              (confirming === u.id ? (
                <span className="flex items-center gap-2 text-xs">
                  <span className="max-w-[220px] text-muted">Inloggningen raderas. Det personen gjort behålls, anonymiserat.</span>
                  <button type="button" onClick={() => (setConfirming(null), run(() => deleteUser(u.id)))} className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle">
                    Ta bort
                  </button>
                  <button type="button" onClick={() => setConfirming(null)} className="rounded-md px-2 py-1 text-muted hover:bg-subtle">
                    Avbryt
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirming(u.id)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-alert">
                  Ta bort
                </button>
              ))}
          </li>
        ))}
      </ul>

      {removed.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Borttagna ({removed.length})</summary>
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-surface">
            {removed.map((u) => (
              <li key={u.id} className="flex items-center gap-3 px-5 py-2 text-muted">
                <span className="min-w-0 flex-1 truncate">{u.full_name ?? u.email}</span>
                <button type="button" onClick={() => run(() => setUserActive(u.id, true))} className="rounded-md px-2 py-1 text-xs hover:bg-subtle hover:text-ink">
                  Återställ
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const lastSeen = (iso: string, tz: string) =>
  formatInTz(iso, tz, { day: "numeric", month: "short", year: "numeric" }) + ` ${clockInTz(iso, tz)}`;
const date = (iso: string | null, tz: string) => (iso ? formatInTz(iso, tz, { day: "numeric", month: "short" }) : "");

/** Fliken Inbjudna: har fått en inbjudan men inte loggat in än. */
export function InvitedList({ users }: { users: AdminUser[] }) {
  const tz = useTimeZone();
  const { error, pending, run } = useRun();
  const [confirming, setConfirming] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {users.length === 0 && <li className="px-5 py-3 text-sm text-muted">Inga väntande inbjudningar.</li>}
        {users.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-5 py-2.5">
            <Avatar name={u.full_name ?? u.email} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{u.full_name ?? u.email}</span>
              <span className="block truncate text-xs text-muted">{sub(u)}</span>
            </span>
            <span className="shrink-0 text-xs text-muted">
              {u.role === "admin" ? "Admin · " : ""}Inbjuden {date(u.invited_at, tz)}
            </span>
            {confirming === u.id ? (
              <span className="flex items-center gap-1 text-xs">
                <button type="button" onClick={() => (setConfirming(null), run(() => revokeInvite(u.id)))} className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle">
                  Dra tillbaka
                </button>
                <button type="button" onClick={() => setConfirming(null)} className="rounded-md px-2 py-1 text-muted hover:bg-subtle">
                  Avbryt
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirming(u.id)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-alert">
                Dra tillbaka
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
