"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check } from "lucide-react";
import { switchAccount } from "@/lib/actions/dev";
import { setDemoPersona } from "@/lib/actions/demoPersona";
import type { Profile } from "@/lib/types";
import { Avatar } from "./AssigneeMenu";
import { useT } from "./LocaleProvider";

const ROLE: Record<Profile["role"], string> = {
  admin: "Admin",
  projektledare: "Projektledare",
  medarbetare: "Medarbetare",
  ekonomi: "Ekonomi",
};

/**
 * Byt konto med ett klick. I demoläge (ingen Supabase): byt mellan de tre demorollerna
 * (admin, anställd, kund) – sparas i en cookie, ingen inloggning. Annars (lokal utveckling
 * med riktig databas): logga in som ett annat konto utan lösenord.
 */
export function DevAccountSwitcher({
  accounts,
  currentId,
  demo = false,
}: {
  accounts: Profile[];
  currentId: string;
  demo?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const tr = useT();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const run = (id: string) =>
    startTransition(async () => {
      setError(null);
      const res = await (demo ? setDemoPersona(id) : switchAccount(id));
      if (res.error) return setError(res.error);
      setOpen(false);
      router.refresh();
    });

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={demo ? tr("Byt roll (demo)") : tr("Byt konto (endast under utveckling)")}
        aria-label={demo ? tr("Byt roll") : tr("Byt konto")}
        className="rounded p-0.5 text-muted hover:text-ink"
      >
        <ArrowLeftRight size={16} />
      </button>

      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-64 rounded-lg border border-line bg-surface p-1 shadow-lg">
          <p className="flex items-center justify-between px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">
            {demo ? tr("Byt roll") : tr("Byt konto")}
            <span className="rounded bg-sun-100 px-1 py-px text-[10px] normal-case tracking-normal text-sun-900">{demo ? tr("Demo") : tr("Utveckling")}</span>
          </p>
          <ul>
            {accounts.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  disabled={pending || a.id === currentId}
                  onClick={() => run(a.id)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-subtle disabled:cursor-default disabled:hover:bg-transparent"
                >
                  <Avatar name={a.full_name ?? a.email} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{a.full_name ?? a.email}</span>
                    <span className="block text-xs text-muted">{a.user_type === "kund" ? tr("Kund") : tr(ROLE[a.role])}</span>
                  </span>
                  {a.id === currentId && <Check size={14} className="text-primary" />}
                </button>
              </li>
            ))}
          </ul>
          {pending && <p className="px-2 py-1.5 text-xs text-muted">{tr("Byter…")}</p>}
          {error && (
            <p role="alert" className="px-2 py-1.5 text-xs text-alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
