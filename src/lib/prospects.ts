import { CalendarCheck, FileText, Mail, MessageSquareText, Phone, type LucideIcon } from "lucide-react";

/** Var i säljprocessen ett prospekt är. Ordningen är kolumnernas ordning på tavlan. */
export type ProspectStatus = "ny" | "kontaktad" | "mote" | "offert" | "vunnen" | "forlorad";

/**
 * Statusarna med etikett och ton. Tonerna är epic-färgerna i globals.css, så att tavlan
 * känns som resten av Hilltop: grått → blått → turkos → gult → grönt, och rött för förlorad.
 */
export const PROSPECT_STATUSES: { key: ProspectStatus; label: string; dot: string; tag: string }[] = [
  { key: "ny", label: "Ny", dot: "bg-epic-gray-dot", tag: "bg-epic-gray-bg text-epic-gray-fg" },
  { key: "kontaktad", label: "Kontaktad", dot: "bg-epic-blue-dot", tag: "bg-epic-blue-bg text-epic-blue-fg" },
  { key: "mote", label: "Möte bokat", dot: "bg-epic-teal-dot", tag: "bg-epic-teal-bg text-epic-teal-fg" },
  { key: "offert", label: "Offert skickad", dot: "bg-epic-yellow-dot", tag: "bg-epic-yellow-bg text-epic-yellow-fg" },
  { key: "vunnen", label: "Vunnen", dot: "bg-leaf-700", tag: "bg-leaf-100 text-leaf-900" },
  { key: "forlorad", label: "Förlorad", dot: "bg-epic-red-dot", tag: "bg-epic-red-bg text-epic-red-fg" },
];

export const STATUS_OF = Object.fromEntries(PROSPECT_STATUSES.map((s) => [s.key, s])) as Record<ProspectStatus, (typeof PROSPECT_STATUSES)[number]>;
export const isProspectStatus = (v: unknown): v is ProspectStatus => PROSPECT_STATUSES.some((s) => s.key === v);
/** Öppna = fortfarande i pipelinen (inte vunna eller förlorade) */
export const isOpen = (s: ProspectStatus) => s !== "vunnen" && s !== "forlorad";
/** Plats i pipelinen – för att bara flytta framåt automatiskt */
export const stageIndex = (s: ProspectStatus) => PROSPECT_STATUSES.findIndex((x) => x.key === s);

/** Det man kan logga själv. Status och "blev kund" loggas automatiskt. */
export type ActivityKind = "anteckning" | "samtal" | "mejl" | "mote" | "offert";
export const ACTIVITY_KINDS: { key: ActivityKind; label: string; verb: string; icon: LucideIcon; placeholder: string }[] = [
  { key: "anteckning", label: "Anteckning", verb: "skrev en anteckning", icon: MessageSquareText, placeholder: "Skriv en anteckning…" },
  { key: "samtal", label: "Samtal", verb: "ringde", icon: Phone, placeholder: "Vad pratade ni om?" },
  { key: "mejl", label: "Mejl", verb: "mejlade", icon: Mail, placeholder: "Vad skickade du? T.ex. presentation av byrån" },
  { key: "mote", label: "Möte", verb: "hade ett möte", icon: CalendarCheck, placeholder: "Vad kom ni fram till?" },
  { key: "offert", label: "Offert", verb: "skickade en offert", icon: FileText, placeholder: "T.ex. Skickat offert på ny webb, 180 000 kr" },
];
export const KIND_OF = Object.fromEntries(ACTIVITY_KINDS.map((k) => [k.key, k])) as Record<ActivityKind, (typeof ACTIVITY_KINDS)[number]>;
export const isActivityKind = (v: unknown): v is ActivityKind => ACTIVITY_KINDS.some((k) => k.key === v);

/** Loggar man ett möte eller en offert flyttas prospektet fram till den statusen (aldrig bakåt). */
export const STATUS_FOR_KIND: Partial<Record<ActivityKind, ProspectStatus>> = { mote: "mote", offert: "offert" };

export type ProspectContact = {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
};

export type Prospect = {
  id: string;
  name: string;
  status: ProspectStatus;
  sort_order: number;
  owner_id: string | null;
  /** Uppskattat värde i kr */
  value: number | null;
  website: string | null;
  description: string | null;
  next_step: string | null;
  /** YYYY-MM-DD */
  follow_up_on: string | null;
  /** Kunden prospektet blev */
  project_id: string | null;
  project_name: string | null;
  contacts: ProspectContact[];
  created_at: string;
  created_by_name: string | null;
  /** Senaste loggade aktivitet (ISO), eller null */
  last_activity_at: string | null;
};

export type ProspectActivity = {
  id: string;
  kind: ActivityKind | "status" | "kund";
  body: string;
  old_value: string | null;
  new_value: string | null;
  author_id: string | null;
  author_name: string | null;
  created_at: string;
};

export type ProspectPatch = Partial<Pick<Prospect, "name" | "status" | "owner_id" | "value" | "website" | "description" | "next_step" | "follow_up_on">>;

/** Föreslår en kundnyckel från namnet, t.ex. "Ny webbplats" → "NW", "Hilltop" → "HIL". */
export function suggestCode(name: string) {
  const words = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(" ")
    .filter(Boolean)
    // Bolagsformer säger inget om kunden
    .filter((w, _, all) => all.length === 1 || !["AB", "HB", "KB", "AS", "OY", "LTD", "INC", "GMBH"].includes(w));
  if (words.length === 0) return "";
  const code = words.length === 1 ? words[0].slice(0, 3) : words.map((w) => w[0]).join("").slice(0, 4);
  return /^[A-Z]/.test(code) && code.length >= 2 ? code : "";
}

/** Belopp i hela kronor: 180 000 kr */
export function formatKr(value: number, locale = "sv-SE") {
  return `${Math.round(value).toLocaleString(locale)} kr`;
}

/** Kort belopp för kolumnrubriker: 1,2 mkr / 450 tkr */
export function formatKrShort(value: number, locale = "sv-SE") {
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString(locale, { maximumFractionDigits: 1 })} mkr`;
  if (value >= 10_000) return `${Math.round(value / 1000).toLocaleString(locale)} tkr`;
  return formatKr(value, locale);
}

/** Gör en webbadress klickbar: lägger till https:// om det saknas */
export const hrefOf = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);
