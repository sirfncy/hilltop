"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LinkSpinner, Spinner } from "@/components/Spinner";

export type PageTab = { key: string; label: string; count?: number | null; href: string };

/** Flikar för en sida: en rad flikar på dator, en rullgardin i mobilen (raden får inte plats där). */
export function PageTabs({ tabs, current, label, className = "mb-8" }: { tabs: PageTab[]; current: string; label: string; /** Luft under flikarna */ className?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <>
      <div className="relative mb-6 sm:hidden">
        <select
          aria-label={label}
          value={current}
          onChange={(e) => {
            const tab = tabs.find((t) => t.key === e.target.value);
            if (tab) startTransition(() => router.push(tab.href));
          }}
          className={`w-full rounded-lg border border-line bg-surface py-2.5 pl-3.5 text-sm font-medium text-ink outline-none focus:border-primary ${pending ? "bg-none!" : ""}`}
        >
          {tabs.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
              {t.count != null ? ` (${t.count})` : ""}
            </option>
          ))}
        </select>
        {/* Rullgardinens pil kommer från den globala select-stilen; när sidan laddas visas en snurra i stället */}
        {pending && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
            <Spinner size={14} />
          </span>
        )}
      </div>

      <nav aria-label={label} className={`hidden gap-6 border-b border-line sm:flex ${className}`}>
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === current ? "page" : undefined}
            className={`-mb-px rounded-none inline-flex items-center gap-1.5 border-b-[3px] pb-2.5 text-sm transition-colors ${
              t.key === current ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            <LinkSpinner size={14}>
              {t.label} {t.count != null && <span className="text-xs text-muted">{t.count}</span>}
            </LinkSpinner>
          </Link>
        ))}
      </nav>
    </>
  );
}
