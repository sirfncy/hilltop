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
  type LucideIcon,
} from "lucide-react";
import type { AppRole } from "@/lib/types";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Vilka roller som ser menyvalet. Utelämnat = alla. */
  roles?: AppRole[];
};

/** Sidomenyn. Ändra ordning, namn eller rättigheter här. */
export const mainNav: NavItem[] = [
  { label: "Inbox", href: "/inbox", icon: Inbox },
  { label: "Mitt arbete", href: "/mitt-arbete", icon: UserRound },
  { label: "Veckoplan", href: "/veckoplan", icon: CalendarDays },
  { label: "Projekt", href: "/projekt", icon: FolderKanban },
  { label: "Bräden", href: "/braden", icon: KanbanSquare },
  { label: "Allokering", href: "/allokering", icon: Users, roles: ["admin", "projektledare"] },
  { label: "Tidrapportering", href: "/tidrapportering", icon: Clock },
  { label: "Fakturering", href: "/fakturering", icon: Receipt, roles: ["admin", "projektledare", "ekonomi"] },
  { label: "Support", href: "/support", icon: LifeBuoy },
];

export const bottomNav: NavItem[] = [
  { label: "Statistik & rapporter", href: "/statistik", icon: BarChart3, roles: ["admin", "projektledare", "ekonomi"] },
];

export function canSee(item: NavItem, role: AppRole) {
  return !item.roles || item.roles.includes(role);
}
