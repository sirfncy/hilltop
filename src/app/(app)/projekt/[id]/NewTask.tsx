"use client";

import { useT } from "@/components/LocaleProvider";
import { useRouter } from "next/navigation";
import { QuickCreate } from "@/components/QuickCreate";
import { createProjectTask } from "@/lib/actions/projectExtras";
import type { Person } from "@/lib/types";

/** Rad för att snabbt lägga till ett ärende: titel, person och estimat. Enter sparar. */
export function NewTask({ projectId, people, meId }: { projectId: string; people: Person[]; meId: string | null }) {
  const router = useRouter();
  const tr = useT();
  return (
    <QuickCreate
      people={people}
      meId={meId}
      placeholder={tr("Nytt ärende – skriv, välj person och estimat, tryck Enter")}
      onCreate={async (task) => {
        const res = await createProjectTask(projectId, task);
        if (res.error) return res.error;
        router.refresh();
      }}
    />
  );
}
