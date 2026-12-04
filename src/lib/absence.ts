/** Typer och etiketter för ledighet/VAB – delas mellan server och klient. */

export type AbsenceKind = "semester" | "ledighet" | "foraldraledighet" | "vab" | "sjuk";
export type AbsenceStatus = "pending" | "approved" | "rejected";

export const ABSENCE_LABEL: Record<AbsenceKind, string> = {
  semester: "Semester",
  ledighet: "Ledighet",
  foraldraledighet: "Föräldra\u00ADledighet", // mjukt bindestreck: bryts som "Föräldra-/ledighet" när det är trångt
  vab: "VAB",
  sjuk: "Sjuk",
};

/** Färg per sort, så frånvaron syns tydligt i veckan. */
export const ABSENCE_STYLE: Record<AbsenceKind, string> = {
  semester: "bg-epic-yellow-bg text-epic-yellow-fg",
  ledighet: "bg-epic-blue-bg text-epic-blue-fg",
  foraldraledighet: "bg-epic-purple-bg text-epic-purple-fg",
  vab: "bg-epic-orange-bg text-epic-orange-fg",
  sjuk: "bg-epic-red-bg text-epic-red-fg",
};

export const ABSENCE_DOT: Record<AbsenceKind, string> = {
  semester: "bg-epic-yellow-dot",
  ledighet: "bg-epic-blue-dot",
  foraldraledighet: "bg-epic-purple-dot",
  vab: "bg-epic-orange-dot",
  sjuk: "bg-epic-red-dot",
};

/** Semester i år: totalt, använt (väntande + godkänt) och kvar – i dagar. */
export type VacationBalance = { total: number; used: number; remaining: number };

export const ABSENCE_STATUS_LABEL: Record<AbsenceStatus, string> = {
  pending: "Väntar",
  approved: "Godkänd",
  rejected: "Nekad",
};

export type Absence = {
  id: string;
  kind: AbsenceKind;
  start_date: string;
  end_date: string;
  /** null = hela dagar */
  hours_per_day: number | null;
  note: string | null;
  status: AbsenceStatus;
  /** Vem som ansökt – bara ifylld i listan att besluta om */
  person?: string | null;
};

