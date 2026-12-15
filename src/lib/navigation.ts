import {
  Inbox,
  UserRound,
  CalendarDays,
  Building2,
  Users,
  Clock,
  Receipt,
  LifeBuoy,
  BarChart3,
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
  /** Fakturering: admin, och den som är projektledare för minst en kund. */
  billing?: boolean;
  /** true = sidan är inte byggd än; visas nedtonad i menyn. Ta bort när sidan finns. */
  comingSoon?: boolean;
};

/** Sidomenyn. (Inställningar ligger i användarmenyn längst ner.) Ändra ordning, namn eller rättigheter här. */
export const mainNav: NavItem[] = [
  { label: "Inbox", href: "/inbox", icon: Inbox },
  { label: "Mitt arbete", href: "/mitt-arbete", icon: UserRound },
  { label: "Veckoplan", href: "/veckoplan", icon: CalendarDays },
  { label: "Kunder", href: "/projekt", icon: Building2 },
  { label: "Allokering", href: "/allokering", icon: Users },
  { label: "Tidrapportering", href: "/tidrapportering", icon: Clock },
  { label: "Fakturering", href: "/fakturering", icon: Receipt, billing: true },
  { label: "Support", href: "/support", icon: LifeBuoy },
];

/** Administration – visas under ett streck, bara för dem som har rätt roll. */
export const adminNav: NavItem[] = [
  { label: "Statistik & rapporter", href: "/statistik", icon: BarChart3, roles: ["admin", "projektledare"] },
  { label: "Användare", href: "/anvandare", icon: UserCog, roles: ["admin"] },
];

/** `canBill` = admin, eller projektledare för minst en kund. */
export function canSee(item: NavItem, role: AppRole, canBill = false) {
  if (item.billing) return role === "admin" || canBill;
  return !item.roles || item.roles.includes(role);
}
