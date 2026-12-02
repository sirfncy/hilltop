/** 1.5 → "1,5 h", 0.25 → "0,25 h", 8 → "8 h" */
export function formatHours(hours: number) {
  return `${String(Math.round(hours * 100) / 100).replace(".", ",")} h`;
}
