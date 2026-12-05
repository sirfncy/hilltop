import { Eye } from "lucide-react";
import { formatInTz } from "@/lib/timezone";

/** Datum + klockslag i användarens tidszon (tz från useTimeZone). */
export function formatSeen(iso: string, tz: string) {
  return formatInTz(iso, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Litet öga som visar att något är sett. Texten syns när man håller musen över. */
export function SeenIcon({ label }: { label: string }) {
  return (
    <span title={label} className="inline-flex shrink-0 text-muted">
      <Eye size={13} aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
}
