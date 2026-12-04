/** 1.5 → "1,5 h", 0.25 → "0,25 h", 8 → "8 h" */
export function formatHours(hours: number) {
  return `${String(Math.round(hours * 100) / 100).replace(".", ",")} h`;
}

/** Timmar som text: 1,5 h. Noll blir "–". */
export const fmtHours = (h: number) => (h === 0 ? "–" : `${Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, "").replace(".", ",")} h`);
