import {
  Inbox,
  UserRound,
  CalendarDays,
  FolderKanban,
  KanbanSquare,
  Users,
  Clock,
  Receipt,
  LifeBuoy,
  BarChart3,
  Settings,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import type { AppRole } from "@/lib/types";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Vilka roller som ser menyvalet. Utelämnat = alla. */
  roles?: AppRole[];
  /** true = sidan är inte byggd än; visas nedtonad i menyn. Ta bort när sidan finns. */
  comingSoon?: boolean;
};

/** Sidomenyn. Ändra ordning, namn eller rättigheter här. */
export const mainNav: NavItem[] = [
  { label: "Inbox", href: "/inbox", icon: Inbox, comingSoon: true },
  { label: "Mitt arbete", href: "/mitt-arbete", icon: UserRound, comingSoon: true },
  { label: "Veckoplan", href: "/veckoplan", icon: CalendarDays },
  { label: "Projekt", href: "/projekt", icon: FolderKanban },
  { label: "Bräden", href: "/braden", icon: KanbanSquare },
  { label: "Allokering", href: "/allokering", icon: Users },
  { label: "Tidrapportering", href: "/tidrapportering", icon: Clock },
  { label: "Fakturering", href: "/fakturering", icon: Receipt, roles: ["admin", "projektledare", "ekonomi"], comingSoon: true },
  { label: "Support", href: "/support", icon: LifeBuoy, comingSoon: true },
  { label: "Inställningar", href: "/installningar", icon: Settings },
];

/** Administration – visas under ett streck, bara för dem som har rätt roll. */
export const adminNav: NavItem[] = [
  { label: "Statistik & rapporter", href: "/statistik", icon: BarChart3, roles: ["admin", "projektledare", "ekonomi"], comingSoon: true },
  { label: "Användare", href: "/anvandare", icon: UserCog, roles: ["admin"] },
];

export function canSee(item: NavItem, role: AppRole) {
  return !item.roles || item.roles.includes(role);
}
