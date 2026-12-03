"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronsUpDown, LogOut } from "lucide-react";
import { adminNav, canSee, mainNav, type NavItem } from "@/lib/navigation";
import type { Profile } from "@/lib/types";
import { DevAccountSwitcher } from "./DevAccountSwitcher";
import { TimeReminder } from "./TimeReminder";
import { NotificationBell } from "./NotificationBell";
import { AvatarUpload } from "./AvatarUpload";

const roleLabel: Record<Profile["role"], string> = {
  admin: "Admin",
  projektledare: "Användare",
  medarbetare: "Användare",
  ekonomi: "Ekonomi",
};

export function Sidebar({
  profile,
  demo,
  devAccounts,
}: {
  profile: Profile;
  demo: boolean;
  /** Bara under lokal utveckling: konton att växla mellan. */
  devAccounts?: Profile[] | null;
}) {
  const pathname = usePathname();

  const admin = adminNav.filter((i) => canSee(i, profile.role));
  const renderItem = (item: NavItem) => {
    const active = pathname === item.href || pathname.startsWith(item.href + "/");
    const Icon = item.icon;

    // Sidor som inte är byggda än: nedtonade och inte klickbara
    if (item.comingSoon) {
      return (
        <li key={item.href}>
          <span
            aria-disabled="true"
            title="Kommer snart"
            className="flex cursor-default select-none items-center gap-2.5 rounded-md px-2.5 py-1.5 text-muted/70"
          >
            <Icon size={16} strokeWidth={1.8} className="text-muted/50" />
            {item.label}
            <span className="sr-only"> (kommer snart)</span>
          </span>
        </li>
      );
    }

    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors ${
            active ? "bg-nav-active font-medium text-ink" : "text-ink-2 hover:bg-nav-active/60 hover:text-ink"
          }`}
        >
          <Icon size={16} strokeWidth={1.8} className={active ? "text-primary" : "text-muted"} />
          {item.label}
        </Link>
      </li>
    );
  };

  return (
    <aside className="grain flex h-full w-56 shrink-0 flex-col border-r border-line bg-nav">
      <div className="flex items-center px-5 pb-6 pt-5">
        <span className="font-display text-xl font-bold tracking-tight">Hilltop</span>
        {demo && <span className="ml-2 rounded bg-sun-100 px-1.5 py-0.5 text-[11px] text-sun-900">Demo</span>}
        {!demo && (
          <span className="-mr-1.5 ml-auto">
            <NotificationBell />
          </span>
        )}
      </div>

      <nav className="flex-1 px-3 pb-3">
        <ul className="space-y-px">{mainNav.filter((i) => canSee(i, profile.role)).map(renderItem)}</ul>
        {admin.length > 0 && (
          <>
            <hr className="mx-2 my-3 border-line" />
            <ul className="space-y-px">{admin.map(renderItem)}</ul>
          </>
        )}
      </nav>

      <div className="flex items-center gap-1 border-t border-line px-2 py-2">
        <ProfileMenu profile={profile} demo={demo} />
        {devAccounts && (
          <span className="pr-2">
            <DevAccountSwitcher accounts={devAccounts} currentId={profile.id} />
          </span>
        )}
      </div>
      {!demo && <TimeReminder />}
    </aside>
  );
}

/** Profilen längst ner: klicka för att logga ut. */
function ProfileMenu({ profile, demo }: { profile: Profile; demo: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const name = profile.full_name ?? profile.email ?? "?";

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={root} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-nav-active/60"
      >
        {profile.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- profilbild från Supabase Storage
          <img src={profile.avatar_url} alt="" className="size-7 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-medium text-primary">
            {name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          <span className="block text-xs text-muted">{roleLabel[profile.role]}</span>
        </span>
        <ChevronsUpDown size={14} className="shrink-0 text-muted" />
      </button>

      {open && (
        <div role="menu" className="absolute bottom-full left-0 z-30 mb-2 w-full min-w-48 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {!demo && (
            <div className="flex items-center gap-2 px-2 pb-2 pt-1">
              <AvatarUpload userId={profile.id} name={name} src={profile.avatar_url} />
              <span className="text-xs text-muted">Klicka på bilden för att byta</span>
            </div>
          )}
          {profile.email && <p className="truncate px-2 pb-1.5 pt-1 text-xs text-muted">{profile.email}</p>}
          {demo ? (
            <p className="px-2 py-1.5 text-xs text-muted">Demoläge – ingen inloggning.</p>
          ) : (
            <form action="/auth/signout" method="post">
              <button
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-ink-2 hover:bg-subtle hover:text-ink"
              >
                <LogOut size={16} className="text-muted" />
                Logga ut
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
