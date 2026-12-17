"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, FileText, Inbox, KanbanSquare, FolderKanban, ListChecks, Menu, Rocket, Users, X, Layers, LifeBuoy, type LucideIcon } from "lucide-react";
import type { Profile, ProjectSummary } from "@/lib/types";
import { t, type Locale } from "@/lib/i18n";
import { InboxDot, ProfileMenu } from "./Sidebar";
import { DevAccountSwitcher } from "./DevAccountSwitcher";
import { DesktopBridge } from "./DesktopBridge";

const ZERO = Promise.resolve(0);

/** Flikarna inne i ett projekt – för kunder ligger de i sidomenyn i stället för överst på sidan. */
const PROJECT_TABS: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "bradet", label: "Brädet", icon: KanbanSquare },
  { key: "backlog", label: "Backlog", icon: ListChecks },
  { key: "avslutade", label: "Avslutade", icon: CheckCircle2 },
  { key: "epics", label: "Epics", icon: Layers },
  { key: "releaser", label: "Releaser", icon: Rocket },
  { key: "dokument", label: "Dokument", icon: FileText },
  { key: "anvandare", label: "Användare", icon: Users },
  { key: "support", label: "Support", icon: LifeBuoy },
];

/** Support-fliken visas bara när supporten är påslagen för kunden */
const tabsFor = (p: ProjectSummary) => PROJECT_TABS.filter((tab) => tab.key !== "support" || p.support_enabled !== false);

const itemClass = (active: boolean) =>
  `flex items-center gap-3 rounded-md px-3 py-2 transition-colors ${
    active ? "bg-nav-active font-medium text-ink" : "text-ink-2 hover:bg-nav-active/60 hover:text-ink"
  }`;

/** Support ligger sist och skiljer sig bara med en ram – samma bakgrund som övriga menyval. */
const supportClass = (active: boolean) =>
  `flex items-center gap-3 rounded-lg border px-3 py-2 transition-colors ${
    active ? "border-primary bg-nav-active font-medium text-ink" : "border-muted/40 text-ink-2 hover:bg-nav-active/60 hover:text-ink"
  }`;

/**
 * Sidomenyn för kunder. De ser bara sina projekt, och när de är inne i ett projekt
 * dess flikar. Inget av resten av appens meny (inbox, tidrapportering, admin m.m.).
 */
export function CustomerSidebar({
  profile,
  demo,
  projects,
  devAccounts,
  inboxUnread = ZERO,
  locale = "sv",
}: {
  profile: Profile;
  demo: boolean;
  projects: ProjectSummary[];
  /** I demoläge: de tre demorollerna att växla mellan. */
  devAccounts?: Profile[] | null;
  inboxUnread?: Promise<number>;
  locale?: Locale;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Stäng mobilmenyn när man byter sida
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  const activeProjectId = pathname.match(/^\/kunder\/([^/]+)/)?.[1] ?? null;
  const flik = searchParams.get("flik");
  // Bara satt när vi faktiskt är inne på ett projekt – annars ska ingen flik vara markerad (t.ex. på Inbox)
  const activeTab = activeProjectId ? (PROJECT_TABS.find((x) => x.key === flik)?.key ?? "bradet") : null;

  const brand = <span className="font-display text-2xl font-bold tracking-tight">Hilltop</span>;
  const demoBadge = demo && <span className="ml-2 rounded bg-sun-100 px-1.5 py-0.5 text-[11px] text-sun-900">Demo</span>;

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
        {demoBadge}
      </div>
      {mobileOpen && <div className="fixed inset-0 z-40 bg-scrim/30 lg:hidden" onClick={() => setMobileOpen(false)} aria-hidden />}

      <aside
        data-customer-nav
        className={`grain fixed inset-y-0 left-0 z-50 flex h-full w-72 max-w-[85vw] shrink-0 flex-col border-r border-line bg-nav transition-transform lg:static lg:z-auto lg:w-60 lg:max-w-none lg:translate-none lg:transition-none xl:w-64 ${
          mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center px-5 pb-6 pt-6">
          {brand}
          {demoBadge}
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
          <ul>
            <li className="py-px">
              <Link href="/inbox" aria-current={pathname === "/inbox" ? "page" : undefined} className={itemClass(pathname === "/inbox")}>
                <Inbox size={18} strokeWidth={1.8} className={pathname === "/inbox" ? "text-primary" : "text-muted"} />
                {t(locale, "Inbox")}
                <InboxDot count={inboxUnread} locale={locale} />
              </Link>
            </li>
            {projects.length === 1
              ? tabsFor(projects[0]).map((tab) => {
                  const p = projects[0];
                  const active = tab.key === activeTab;
                  const Icon = tab.icon;
                  return (
                    <li key={tab.key} className={tab.key === "support" ? "pt-4" : "py-px"}>
                      <Link
                        href={tab.key === "bradet" ? `/kunder/${p.id}` : `/kunder/${p.id}?flik=${tab.key}`}
                        aria-current={active ? "page" : undefined}
                        className={tab.key === "support" ? supportClass(active) : itemClass(active)}
                      >
                        <Icon size={18} strokeWidth={1.8} className={active ? "text-primary" : "text-muted"} />
                        {t(locale, tab.label)}
                      </Link>
                    </li>
                  );
                })
              : projects.map((p) => {
                  const open = p.id === activeProjectId;
                  return (
                    <li key={p.id} className="py-px">
                      <Link
                        href={`/kunder/${p.id}`}
                        className={itemClass(false)}
                      >
                        <FolderKanban size={18} strokeWidth={1.8} className={open ? "text-primary" : "text-muted"} />
                        <span className={`min-w-0 flex-1 truncate ${open ? "font-medium text-ink" : ""}`}>{p.name}</span>
                      </Link>
                      {open && (
                        <ul className="ml-[22px] mt-1 border-l border-line pl-2">
                          {tabsFor(p).map((tab) => {
                            const active = tab.key === activeTab;
                            const Icon = tab.icon;
                            return (
                              <li key={tab.key} className={tab.key === "support" ? "pt-3" : "py-px"}>
                                <Link
                                  href={tab.key === "bradet" ? `/kunder/${p.id}` : `/kunder/${p.id}?flik=${tab.key}`}
                                  aria-current={active ? "page" : undefined}
                                  className={tab.key === "support" ? supportClass(active) : itemClass(active)}
                                >
                                  <Icon size={16} strokeWidth={1.8} className={active ? "text-primary" : "text-muted"} />
                                  {t(locale, tab.label)}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </li>
                  );
                })}
          </ul>
          {projects.length === 0 && <p className="px-3 py-2 text-sm text-muted">{t(locale, "Inga projekt än.")}</p>}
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
      {!demo && <DesktopBridge customer />}
    </>
  );
}
