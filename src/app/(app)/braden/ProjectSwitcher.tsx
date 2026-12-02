"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { FilterMenu } from "@/components/FilterMenu";
import type { ProjectSummary } from "@/lib/types";

/** Brädets rubrik: projektets namn med pil – klicka för att söka och byta projekt. */
export function ProjectSwitcher({
  projects,
  currentId,
}: {
  projects: Pick<ProjectSummary, "id" | "name" | "code">[];
  currentId: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <header className={`pb-6 transition-opacity ${pending ? "opacity-60" : ""}`}>
      <FilterMenu
        variant="title"
        label="Projekt"
        allLabel="Alla projekt"
        searchPlaceholder="Sök projekt…"
        value={currentId ?? ""}
        options={projects.map((p) => ({ value: p.id, label: p.name, hint: p.code }))}
        onChange={(id) => startTransition(() => router.push(id ? `/braden?projekt=${id}` : "/braden"))}
      />
    </header>
  );
}
