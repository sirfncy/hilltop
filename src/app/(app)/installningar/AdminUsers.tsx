"use client";

import { useState, useTransition } from "react";
import { UserPlus } from "lucide-react";
import { AvatarUpload } from "@/components/AvatarUpload";
import { inviteUser, setUserActive, setUserRole } from "@/lib/actions/users";
import type { AdminUser } from "@/lib/settings";

/** Admin: alla användare – roll, profilbild, bjud in och ta bort. */
export function AdminUsers({ users, meId, canInvite }: { users: AdminUser[]; meId: string | null; canInvite: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");

  const run = (action: () => Promise<{ error?: string }>, ok?: string) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
      setNotice(res.error ? null : (ok ?? null));
    });

  const active = users.filter((u) => u.active);
  const removed = users.filter((u) => !u.active);

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            const res = await inviteUser(email, name);
            if (!res.error) {
              setEmail("");
              setName("");
            }
            return res;
          }, `Inbjudan skickad till ${email}.`);
        }}
      >
        <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="namn@foretag.se" aria-label="E-post" className="min-w-56 flex-[2] rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Namn (valfritt)" aria-label="Namn" className="min-w-40 flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary" />
        <button type="submit" disabled={!email.trim() || pending || !canInvite} className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:opacity-50">
          <UserPlus size={15} />
          Bjud in
        </button>
      </form>
      {!canInvite && <p className="text-xs text-muted">Inbjudningar kräver SUPABASE_SECRET_KEY i .env.local.</p>}
      {error && <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-leaf-300 bg-leaf-100 px-3 py-2 text-sm text-leaf-900">{notice}</p>}

      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {active.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-5 py-2.5">
            <AvatarUpload userId={u.id} name={u.full_name ?? u.email} src={u.avatar_url} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                {u.full_name ?? u.email}
                {u.id === meId && <span className="text-muted"> (du)</span>}
              </span>
              <span className="block truncate text-xs text-muted">{u.email}</span>
            </span>
            <select
              value={u.role === "admin" ? "admin" : "medarbetare"}
              disabled={u.id === meId}
              onChange={(e) => run(() => setUserRole(u.id, e.target.value as "admin" | "medarbetare"))}
              aria-label={`Roll för ${u.full_name ?? u.email}`}
              className="rounded-md border border-line bg-surface py-1 pl-2 text-sm disabled:opacity-60"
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
      <p className="text-xs text-muted">Borttagna kan inte logga in och försvinner ur projekt. Deras tid och ärenden finns kvar.</p>
    </div>
  );
}
