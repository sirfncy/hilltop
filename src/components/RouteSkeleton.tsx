"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useClientLocale } from "@/lib/clientLocale";
import { LocaleProvider } from "./LocaleProvider";
import {
  AllocationSkeleton,
  BillingSkeleton,
  FeaturesSkeleton,
  InvoiceSkeleton,
  InboxSkeleton,
  ListSkeleton,
  MyWorkSkeleton,
  SupportSkeleton,
  ProjectSkeleton,
  ProjectsSkeleton,
  ProspectsSkeleton,
  SettingsSkeleton,
  StatsSkeleton,
  TimeSkeleton,
  UsersSkeleton,
  WeekSkeleton,
} from "./Skeletons";

/**
 * Skelettet som visas medan appens ram läser in inloggning och tidszon (vid sidladdning, inte vid byte mellan sidor).
 * Väljer skelett efter adressen, så att det redan är rätt och inte byts ut när sidan själv börjar ladda.
 */
function Skeletons() {
  const pathname = usePathname();
  const tab = useSearchParams().get("flik") ?? undefined;
  const page = (node: React.ReactNode) => <div className="page">{node}</div>;

  if (pathname === "/inbox") return page(<InboxSkeleton />);
  if (pathname === "/mitt-arbete") return page(<MyWorkSkeleton />);
  if (pathname === "/veckoplan" || pathname === "/") return <div className="page h-full"><WeekSkeleton /></div>;
  if (pathname === "/projekt") return page(<ProjectsSkeleton />);
  if (pathname.startsWith("/projekt/")) return page(<ProjectSkeleton tab={tab} />);
  if (pathname === "/prospekt") return <div className="page flex min-h-full flex-col"><ProspectsSkeleton /></div>;
  if (pathname === "/allokering") return page(<AllocationSkeleton />);
  if (pathname === "/tidrapportering") return page(<TimeSkeleton />);
  if (pathname === "/statistik") return page(<StatsSkeleton />);
  if (pathname === "/anvandare") return page(<UsersSkeleton />);
  if (pathname === "/funktioner") return page(<FeaturesSkeleton />);
  if (pathname === "/installningar") return page(<SettingsSkeleton />);
  if (pathname === "/fakturering") return page(<BillingSkeleton />);
  if (pathname.startsWith("/fakturering/")) return page(<InvoiceSkeleton />);
  if (pathname === "/support") return page(<SupportSkeleton />);
  return page(<ListSkeleton />);
}

/** Projektsidans skelett med rätt flik, för sidans egen Suspense (fliken står i adressen). */
export function ProjectPageSkeleton() {
  return <ProjectSkeleton tab={useSearchParams().get("flik") ?? undefined} />;
}

/**
 * Layoutens fallback. URL-hooks i en fallback kräver en egen Suspense (se Next-dokumentationen för
 * Cache Components), annars kan bygget falla på sidor med dynamiska delar i adressen.
 * Fallbacken ligger utanför layoutens LocaleProvider, så språket läses från kakan här.
 */
export function RouteSkeleton() {
  return (
    <LocaleProvider locale={useClientLocale()}>
      <Suspense fallback={null}>
        <Skeletons />
      </Suspense>
    </LocaleProvider>
  );
}
