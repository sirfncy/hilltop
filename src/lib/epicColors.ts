/** Förvalda epic-färger. Klasserna är skrivna ut i sin helhet så att Tailwind hittar dem. */
export const EPIC_COLORS = {
  gray: { label: "Grå", chip: "border-epic-gray-dot/30 bg-epic-gray-bg text-epic-gray-fg", dot: "bg-epic-gray-dot" },
  blue: { label: "Blå", chip: "border-epic-blue-dot/30 bg-epic-blue-bg text-epic-blue-fg", dot: "bg-epic-blue-dot" },
  teal: { label: "Turkos", chip: "border-epic-teal-dot/30 bg-epic-teal-bg text-epic-teal-fg", dot: "bg-epic-teal-dot" },
  green: { label: "Grön", chip: "border-epic-green-dot/30 bg-epic-green-bg text-epic-green-fg", dot: "bg-epic-green-dot" },
  yellow: { label: "Gul", chip: "border-epic-yellow-dot/30 bg-epic-yellow-bg text-epic-yellow-fg", dot: "bg-epic-yellow-dot" },
  orange: { label: "Orange", chip: "border-epic-orange-dot/30 bg-epic-orange-bg text-epic-orange-fg", dot: "bg-epic-orange-dot" },
  red: { label: "Röd", chip: "border-epic-red-dot/30 bg-epic-red-bg text-epic-red-fg", dot: "bg-epic-red-dot" },
  pink: { label: "Rosa", chip: "border-epic-pink-dot/30 bg-epic-pink-bg text-epic-pink-fg", dot: "bg-epic-pink-dot" },
  purple: { label: "Lila", chip: "border-epic-purple-dot/30 bg-epic-purple-bg text-epic-purple-fg", dot: "bg-epic-purple-dot" },
} as const;

export type EpicColor = keyof typeof EPIC_COLORS;
export const EPIC_COLOR_KEYS = Object.keys(EPIC_COLORS) as EpicColor[];
export const DEFAULT_EPIC_COLOR: EpicColor = "yellow";

export function epicColor(color: string | null | undefined) {
  return EPIC_COLORS[(color ?? DEFAULT_EPIC_COLOR) as EpicColor] ?? EPIC_COLORS[DEFAULT_EPIC_COLOR];
}
