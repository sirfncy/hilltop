"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useEffect, useMemo, useRef, useState } from "react";
import { reconcileStarOverrides, useStarOverrides } from "@/lib/starStore";
import { useInboxUnread } from "@/lib/inboxUnreadStore";
import { setDesktopBadge } from "@/lib/desktop";
import { ChevronsUpDown, LogOut, Menu, Settings, Star, X } from "lucide-react";
import { adminNav, canSee, mainNav, type NavItem } from "@/lib/navigation";
import type { Profile } from "@/lib/types";
import { t, type Locale } from "@/lib/i18n";
import { DevAccountSwitcher } from "./DevAccountSwitcher";
import { MeetReminder } from "./MeetReminder";
import { DesktopBridge } from "./DesktopBridge";
import { TimeReminder } from "./TimeReminder";

/** Sidor vars innehåll ligger i privat cache och därför kan förhämtas (se src/lib/privateCache.ts). */
const PREFETCH_ON_INTENT = new Set([
  "/inbox",
  "/mitt-arbete",
  "/tidrapportering",
  "/veckoplan",
  "/prospekt",
  "/kunder",
  "/allokering",
  "/fakturering",
  "/support",
  "/statistik",
  "/anvandare",
]);

export function Sidebar({
  profile,
  demo,
  devAccounts,
  inboxUnread = ZERO,
  starred: serverStarred = [],
  locale = "sv",
  canBill = false,
  hidden = NONE,
}: {
  profile: Profile;
  /** Menyval som admin har dolt för personen (Användare → personen) */
  hidden?: readonly string[];
  /** Projektledare för minst en kund – ser Fakturering */
  canBill?: boolean;
  demo: boolean;
  /** Bara under lokal utveckling: konton att växla mellan. */
  devAccounts?: Profile[] | null;
  /** Antal olästa i Inbox. Visas som en röd prick (utan siffra) vid menyvalet när det är fler än noll. */
  inboxUnread?: Promise<number>;
  /** Stjärnmarkerade projekt – visas under Projekt */
  starred?: { id: string; name: string }[];
  locale?: Locale;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Stäng mobilmenyn när man byter sida
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  // Stjärnor gäller direkt i menyn: lokala markeringar slås ihop med serverns lista tills servern hunnit ikapp
  const overrides = useStarOverrides();
  useEffect(() => reconcileStarOverrides(new Set(serverStarred.map((p) => p.id))), [serverStarred]);
  const starred = useMemo(() => {
    const list = serverStarred.filter((p) => overrides.get(p.id)?.starred !== false);
    for (const [id, o] of overrides) if (o.starred && !list.some((p) => p.id === id)) list.push({ id, name: o.name });
    return list.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  }, [serverStarred, overrides]);

  // Sidor med privat cache förhämtas med ditt innehåll när du visar att du tänker klicka (musen över, fokus,
  // fingret på skärmen) – då öppnas de direkt. Övriga länkar förhämtar bara sidans ram, som förut.
  const [intent, setIntent] = useState<ReadonlySet<string>>(() => new Set());
  const showIntent = (href: string) => {
    if (PREFETCH_ON_INTENT.has(href) && !intent.has(href)) setIntent((cur) => new Set(cur).add(href));
  };

  const admin = adminNav.filter((i) => canSee(i, profile.role, canBill, hidden));
  const renderItem = (item: NavItem) => {
    // På ett enskilt projekt är det projektet som är markerat, inte "Projekt"
    const active = item.href === "/kunder" && pathname.startsWith("/kunder/") ? false : pathname === item.href || pathname.startsWith(item.href + "/");
    const Icon = item.icon;

    // Sidor som inte är byggda än: nedtonade och inte klickbara
    if (item.comingSoon) {
      return (
        <li key={item.href} className="py-px">
          <span
            aria-disabled="true"
            title={t(locale, "Kommer snart")}
            className="flex cursor-default select-none items-center gap-3 rounded-md px-3 py-2 text-muted/70"
          >
            <Icon size={18} strokeWidth={1.8} className="text-muted/50" />
            {t(locale, item.label)}
            <span className="sr-only"> {t(locale, "(kommer snart)")}</span>
          </span>
        </li>
      );
    }

    return (
      <li key={item.href} className="py-px">
        <Link
          href={item.href}
          prefetch={intent.has(item.href) ? true : undefined}
          onMouseEnter={() => showIntent(item.href)}
          onFocus={() => showIntent(item.href)}
          onTouchStart={() => showIntent(item.href)}
          aria-current={active ? "page" : undefined}
          className={`group flex items-center gap-3 rounded-md px-3 py-2 transition-colors ${
            active ? "bg-nav-active font-medium text-ink" : "text-ink-2 hover:bg-nav-active/60 hover:text-ink"
          }`}
        >
          <Icon
              size={18}
              strokeWidth={1.8}
              className={`transition-[translate,scale,color] duration-200 ease-out motion-safe:group-hover:-translate-y-px motion-safe:group-hover:scale-110 ${
                active ? "text-primary" : "text-muted group-hover:text-ink-2"
              }`}
            />
          {t(locale, item.label)}
          {item.href === "/inbox" && <InboxDot count={inboxUnread} locale={locale} />}
        </Link>
        {item.href === "/kunder" && starred.length > 0 && (
          <ul aria-label={t(locale, "Stjärnmarkerade projekt")} className="mb-1 mt-0.5">
            {starred.map((p) => {
              const open = pathname === `/kunder/${p.id}` || pathname.startsWith(`/kunder/${p.id}/`);
              return (
                <li key={p.id}>
                  <Link
                    href={`/kunder/${p.id}`}
                    aria-current={open ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-md py-1.5 pl-[22px] pr-3 text-[13px] transition-colors ${
                      open ? "bg-nav-active font-medium text-ink" : "text-ink-2 hover:bg-nav-active/60 hover:text-ink"
                    }`}
                  >
                    <Star size={12} className={`shrink-0 ${open ? "text-primary" : "text-muted"}`} aria-hidden />
                    <span className="min-w-0 truncate">{p.name}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };

  const brand = (
    <>
      <span className="font-display text-2xl font-bold tracking-tight">Hilltop</span>
      {demo && <span className="ml-2 rounded bg-sun-100 px-1.5 py-0.5 text-[11px] text-sun-900">Demo</span>}
    </>
  );

  return (
    <>
      {/* Mobil: liten toppbalk med menyknapp */}
      <div className="grain sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-nav px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label={t(locale, "Öppna menyn")}
          aria-expanded={mobileOpen}
          className="-ml-1.5 rounded-md p-1.5 text-ink-2 hover:bg-nav-active/60 hover:text-ink"
        >
          <Menu size={20} />
        </button>
        {brand}
      </div>
      {mobileOpen && <div className="fixed inset-0 z-40 bg-scrim/30 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden />}

    <aside
      className={`grain fixed inset-y-0 left-0 z-50 flex h-full w-72 max-w-[85vw] shrink-0 flex-col border-r border-line bg-nav transition-transform lg:static lg:z-auto lg:w-60 lg:max-w-none lg:translate-none lg:transition-none xl:w-64 ${
        mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
      }`}
    >
      <div className="flex items-center px-5 pb-6 pt-6">
        <span className="font-display text-2xl font-bold tracking-tight">Hilltop</span>
        {demo && <span className="ml-2 rounded bg-sun-100 px-1.5 py-0.5 text-[11px] text-sun-900">Demo</span>}
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label={t(locale, "Stäng menyn")}
          className="-mr-1.5 ml-auto rounded-md p-1.5 text-muted hover:text-ink lg:hidden"
        >
          <X size={18} />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-3">
        <ul>{mainNav.filter((i) => canSee(i, profile.role, canBill, hidden)).map(renderItem)}</ul>
        {admin.length > 0 && (
          <>
            <hr className="mx-3 my-4 border-t border-ink/20" />
            <ul>{admin.map(renderItem)}</ul>
          </>
        )}
      </nav>

      <div className="flex items-center gap-1 border-t border-ink/10 px-2 py-2">
        <ProfileMenu profile={profile} demo={demo} locale={locale} />
        {devAccounts && (
          <span className="pr-2">
            <DevAccountSwitcher accounts={devAccounts} currentId={profile.id} demo={demo} />
          </span>
        )}
      </div>
    </aside>
      {!demo && <TimeReminder />}
      {!demo && <MeetReminder />}
      {!demo && <DesktopBridge />}
    </>
  );
}

const ZERO = Promise.resolve(0);
const NONE: readonly string[] = [];

/**
 * Röd prick vid Inbox när något är oläst. Antalet kommer som ett löfte från servern,
 * så att menyn kan visas direkt och pricken dyker upp när antalet är klart.
 */
export function InboxDot({ count, locale }: { count: Promise<number>; locale: Locale }) {
  return (
    <Suspense fallback={null}>
      <InboxDotInner count={count} locale={locale} />
    </Suspense>
  );
}

function InboxDotInner({ count, locale }: { count: Promise<number>; locale: Locale }) {
  const unread = useInboxUnread(use(count));
  // I Mac-appen syns antalet också på Dock-ikonen
  useEffect(() => setDesktopBadge(unread), [unread]);
  if (unread <= 0) return null;
  return (
    <span className="ml-auto size-2 rounded-full bg-alert">
      <span className="sr-only">{t(locale, "olästa")}</span>
    </span>
  );
}

/** Profilen längst ner: meny med Min profil, Inställningar och Logga ut. */
export function ProfileMenu({ profile, demo, locale }: { profile: Profile; demo: boolean; locale: Locale }) {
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
          <img src={profile.avatar_url} alt="" className="size-8 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-medium text-primary">
            {name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          <span className="block text-xs text-muted">{profile.user_type === "kund" ? t(locale, "Kund") : profile.role === "admin" ? "Admin" : t(locale, "Användare")}</span>
        </span>
        <ChevronsUpDown size={14} className="shrink-0 text-muted" />
      </button>

      {open && (
        <div role="menu" className="absolute bottom-full left-0 z-30 mb-2 w-full min-w-52 rounded-lg border border-line bg-surface p-1 shadow-lg">
          <Link
            role="menuitem"
            href="/installningar"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-ink-2 hover:bg-subtle hover:text-ink"
          >
            <Settings size={16} className="text-muted" />
            {t(locale, "Profilinställningar")}
          </Link>
          <hr className="mx-1 my-1 border-line" />
          {demo ? (
            <p className="px-2.5 py-2 text-xs text-muted">{t(locale, "Demoläge – ingen inloggning.")}</p>
          ) : (
            <form action="/auth/signout" method="post">
              <button
                role="menuitem"
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-ink-2 hover:bg-subtle hover:text-ink"
              >
                <LogOut size={16} className="text-muted" />
                {t(locale, "Logga ut")}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
