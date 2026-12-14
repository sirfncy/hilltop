/** Rent hjälpfunktioner för fakturering – inga server-only imports, så de går att använda i klientkomponenter. */

export type BillableProject = {
  billable: boolean;
  hourly_rate: number | null;
  subprojects: { id: string; hourly_rate: number | null }[];
};

/** "Ej deb." visas när tiden aldrig faktureras: projektet är inte debiterbart, eller (del)projektets timpris är satt till exakt 0 kr. */
export function isNonBillable(project: BillableProject | undefined, subprojectId: string | null): boolean {
  if (!project) return false;
  if (!project.billable) return true;
  const sub = subprojectId ? project.subprojects.find((s) => s.id === subprojectId) : null;
  const rate = sub?.hourly_rate ?? project.hourly_rate;
  return rate === 0;
}
