"use client";

import { useT } from "@/components/LocaleProvider";
import { useRouter } from "next/navigation";
import { QuickCreate } from "@/components/QuickCreate";
import { createProjectTask } from "@/lib/actions/projectExtras";
import type { Person } from "@/lib/types";
import { safeAction } from "@/lib/safeAction";

/** Rad för att snabbt lägga till ett ärende: titel, person och estimat. Enter sparar. */
export function NewTask({ projectId, people, meId, inBacklog = false }: { projectId: string; people: Person[]; meId: string | null; inBacklog?: boolean }) {
  const router = useRouter();
  const tr = useT();
  return (
    <QuickCreate
      people={people}
      meId={meId}
      placeholder={tr("Skapa nytt ärende")}
      onCreate={async (task) => {
        const res = await safeAction(createProjectTask(projectId, { ...task, in_backlog: inBacklog }));
        if (res.error) return res.error;
        router.refresh();
      }}
    />
  );
}
