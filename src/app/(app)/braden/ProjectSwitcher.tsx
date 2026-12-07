"use client";

import { LinkSpinner, Spinner } from "@/components/Spinner";
import { useEffect, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ListChecks } from "lucide-react";
import { FilterMenu } from "@/components/FilterMenu";
import type { ProjectSummary } from "@/lib/types";

/** Brädets rubrik: projektets namn med pil – klicka för att söka och byta projekt. Till höger en genväg till backloggen. */
export function ProjectSwitcher({
  projects,
  currentId,
}: {
  projects: Pick<ProjectSummary, "id" | "name" | "code">[];
  currentId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  // Kom ihåg senaste projektet – brädet öppnas på det nästa gång
  useEffect(() => {
    document.cookie = `braden_projekt=${currentId}; path=/; max-age=31536000; samesite=lax`;
  }, [currentId]);

  return (
    <header className={`flex items-start justify-between gap-4 pb-6 transition-opacity ${pending ? "opacity-60" : ""}`}>
      {pending && <Spinner className="mr-auto mt-2.5" />}
      <FilterMenu
        variant="title"
        label="Projekt"
        allLabel="Alla projekt"
        searchPlaceholder="Sök projekt…"
        value={currentId}
        required
        options={projects.map((p) => ({ value: p.id, label: p.name, hint: p.code }))}
        onChange={(id) => id && startTransition(() => router.push(`/braden?projekt=${id}`))}
      />
      <Link
        href={`/projekt/${currentId}?flik=backlog`}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-2 hover:border-line-strong hover:text-ink"
      >
        <LinkSpinner size={15}>
          <ListChecks size={15} aria-hidden />
        </LinkSpinner>
        Backlog
      </Link>
    </header>
  );
}
