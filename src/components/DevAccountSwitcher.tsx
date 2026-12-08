"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Check } from "lucide-react";
import { switchAccount } from "@/lib/actions/dev";
import type { Profile } from "@/lib/types";
import { Avatar } from "./AssigneeMenu";
import { useT } from "./LocaleProvider";

const ROLE: Record<Profile["role"], string> = {
  admin: "Admin",
  projektledare: "Projektledare",
  medarbetare: "Medarbetare",
  ekonomi: "Ekonomi",
};

/** Byt konto med ett klick. Visas bara under lokal utveckling. */
export function DevAccountSwitcher({
  accounts,
  currentId,
}: {
  accounts: Profile[];
  currentId: string;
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

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      setError(null);
      const res = await action();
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
        title={tr("Byt konto (endast under utveckling)")}
        aria-label={tr("Byt konto")}
        className="rounded p-0.5 text-muted hover:text-ink"
      >
        <ArrowLeftRight size={16} />
      </button>

      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-64 rounded-lg border border-line bg-surface p-1 shadow-lg">
          <p className="flex items-center justify-between px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">
            {tr("Byt konto")}
            <span className="rounded bg-sun-100 px-1 py-px text-[10px] normal-case tracking-normal text-sun-900">{tr("Utveckling")}</span>
          </p>
          <ul>
            {accounts.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  disabled={pending || a.id === currentId}
                  onClick={() => run(() => switchAccount(a.id))}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-subtle disabled:cursor-default disabled:hover:bg-transparent"
                >
                  <Avatar name={a.full_name ?? a.email} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{a.full_name ?? a.email}</span>
                    <span className="block text-xs text-muted">{tr(ROLE[a.role])}</span>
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
