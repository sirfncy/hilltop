"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { bottomNav, canSee, mainNav, type NavItem } from "@/lib/navigation";
import type { Profile } from "@/lib/types";

const roleLabel: Record<Profile["role"], string> = {
  admin: "Admin",
  projektledare: "Projektledare",
  medarbetare: "Medarbetare",
  ekonomi: "Ekonomi",
};

export function Sidebar({ profile, demo }: { profile: Profile; demo: boolean }) {
  const pathname = usePathname();

  const renderItem = (item: NavItem) => {
    const active = pathname === item.href || pathname.startsWith(item.href + "/");
    const Icon = item.icon;
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors ${
            active ? "bg-subtle font-medium text-ink" : "text-ink-2 hover:bg-subtle hover:text-ink"
          }`}
        >
          <Icon size={16} strokeWidth={1.8} className={active ? "text-primary" : "text-muted"} />
          {item.label}
        </Link>
      </li>
    );
  };

  return (
    <aside className="flex h-full w-56 shrink-0 flex-col border-r border-line bg-surface">
      <div className="px-5 pb-6 pt-5">
        <span className="font-display text-base font-bold tracking-tight">Hilltop</span>
        {demo && <span className="ml-2 rounded bg-sun-100 px-1.5 py-0.5 text-[11px] text-sun-900">Demo</span>}
      </div>

      <nav className="flex flex-1 flex-col justify-between px-3 pb-3">
        <ul className="space-y-px">{mainNav.filter((i) => canSee(i, profile.role)).map(renderItem)}</ul>
        <ul className="space-y-px">{bottomNav.filter((i) => canSee(i, profile.role)).map(renderItem)}</ul>
      </nav>

      <div className="flex items-center gap-3 border-t border-line px-4 py-3">
        <div className="grid size-7 place-items-center rounded-full bg-primary-soft text-xs font-medium text-primary">
          {(profile.full_name ?? profile.email ?? "?").slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium">{profile.full_name ?? profile.email}</div>
          <div className="text-xs text-muted">{roleLabel[profile.role]}</div>
        </div>
        {!demo && (
          <form action="/auth/signout" method="post">
            <button className="text-muted hover:text-ink" title="Logga ut" aria-label="Logga ut">
              <LogOut size={16} />
            </button>
          </form>
        )}
      </div>
    </aside>
  );
}
