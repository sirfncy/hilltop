/** Typer och etiketter för ledighet/VAB – delas mellan server och klient. */

export type AbsenceKind = "semester" | "ledighet" | "vab";
export type AbsenceStatus = "pending" | "approved" | "rejected";

export const ABSENCE_LABEL: Record<AbsenceKind, string> = {
  semester: "Semester",
  ledighet: "Ledighet",
  vab: "VAB",
};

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

