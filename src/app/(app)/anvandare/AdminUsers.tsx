"use client";

import { useState, useTransition } from "react";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Avatar } from "@/components/AssigneeMenu";
import { revokeInvite, setUserActive, setUserRole } from "@/lib/actions/users";
import type { AdminUser } from "@/lib/settings";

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
  const { error, pending, run } = useRun();
  const [confirming, setConfirming] = useState<string | null>(null);
  const active = users.filter((u) => u.active);
  const removed = users.filter((u) => !u.active);

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">{error}</p>}

      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {active.length === 0 && <li className="px-5 py-3 text-sm text-muted">Inga användare.</li>}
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
                <span className="flex items-center gap-1 text-xs">
                  <button type="button" onClick={() => (setConfirming(null), run(() => setUserActive(u.id, false)))} className="rounded-md px-2 py-1 font-medium text-alert hover:bg-subtle">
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

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("sv-SE", { day: "numeric", month: "short" }) : "");

/** Fliken Inbjudna: har fått en inbjudan men inte loggat in än. */
export function InvitedList({ users }: { users: AdminUser[] }) {
  const { error, pending, run } = useRun();
  const [confirming, setConfirming] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">{error}</p>}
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
              {u.role === "admin" ? "Admin · " : ""}Inbjuden {date(u.invited_at)}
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
