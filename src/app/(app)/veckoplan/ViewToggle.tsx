import Link from "next/link";
import { CalendarDays, List } from "lucide-react";

/** Växlar mellan kalendern och listan över mitt arbete på Veckoplan. */
export function ViewToggle({ view }: { view: "kalender" | "lista" }) {
  const item = (active: boolean) =>
    `rounded p-1.5 ${active ? "bg-subtle text-ink" : "text-muted hover:text-ink"}`;
  return (
    <div role="group" aria-label="Vy" className="mr-1 inline-flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5">
      <Link href="/veckoplan" aria-label="Kalender" title="Kalender" aria-current={view === "kalender" ? "page" : undefined} className={item(view === "kalender")}>
        <CalendarDays size={16} />
      </Link>
      <Link href="/veckoplan?vy=lista" aria-label="Lista – mitt arbete" title="Lista – mitt arbete" aria-current={view === "lista" ? "page" : undefined} className={item(view === "lista")}>
        <List size={16} />
      </Link>
    </div>
  );
}
