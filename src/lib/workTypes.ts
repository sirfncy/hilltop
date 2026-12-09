/** Arbetstyper och arbetsroller – delas mellan server och klient. */

import type { WorkRole } from "@/lib/types";

export const WORK_ROLE_LABEL: Record<WorkRole, string> = {
  designer: "Designer",
  backend: "Backend",
  frontend: "Frontend",
  projektledare: "Projektledare",
};

export const WORK_ROLES: WorkRole[] = ["designer", "backend", "frontend", "projektledare"];

/** Vilken arbetstyp (nyckel i work_types) som är förvald för varje arbetsroll. */
export const WORK_ROLE_DEFAULT_TYPE: Record<WorkRole, string> = {
  designer: "design",
  backend: "backend",
  frontend: "frontend",
  projektledare: "projektledning",
};
