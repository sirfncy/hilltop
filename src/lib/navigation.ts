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
  Handshake,
  ToggleRight,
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
  { label: "Prospekt", href: "/prospekt", icon: Handshake },
  { label: "Allokering", href: "/allokering", icon: Users },
  { label: "Tidrapportering", href: "/tidrapportering", icon: Clock },
  { label: "Fakturering", href: "/fakturering", icon: Receipt, billing: true },
  { label: "Support", href: "/support", icon: LifeBuoy },
];

/** Administration – visas under ett streck, bara för dem som har rätt roll. */
export const adminNav: NavItem[] = [
  { label: "Statistik & rapporter", href: "/statistik", icon: BarChart3, roles: ["admin", "projektledare"] },
  { label: "Användare", href: "/anvandare", icon: UserCog, roles: ["admin"] },
  { label: "Funktioner", href: "/funktioner", icon: ToggleRight, roles: ["admin"] },
];

/**
 * Menyval som admin kan dölja för en person (Användare → klicka på personen). Användare och Funktioner
 * går inte att dölja, så att ingen admin kan stänga ute sig själv.
 */
export const HIDEABLE_NAV: NavItem[] = [...mainNav, ...adminNav.filter((i) => i.href !== "/anvandare" && i.href !== "/funktioner")];
export const NAV_HREFS = HIDEABLE_NAV.map((i) => i.href);

/** `canBill` = admin, eller projektledare för minst en kund. `hidden` = menyval som admin har dolt för personen. */
export function canSee(item: NavItem, role: AppRole, canBill = false, hidden: readonly string[] = []) {
  if (hidden.includes(item.href) && NAV_HREFS.includes(item.href)) return false;
  if (item.billing) return role === "admin" || canBill;
  return !item.roles || item.roles.includes(role);
}
