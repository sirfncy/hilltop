import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { BoardSkeleton } from "@/components/Skeletons";
import { getMyRole, getPeople } from "@/lib/data/people";
import { getCurrentProfile } from "@/lib/auth";
import { getBoardView, getProject, getProjects } from "@/lib/data/projects";
import { getTaskRef } from "@/lib/data/projectExtras";
import { getLocale } from "@/lib/locale";
import { KanbanBoard } from "./KanbanBoard";
import { ProjectSwitcher } from "./ProjectSwitcher";

export const metadata = { title: "Brädet · Hilltop" };

export default function Page({ searchParams }: PageProps<"/braden">) {
  return (
    <Suspense fallback={<div className="page h-full"><BoardSkeleton /></div>}>
      <BoardPage searchParams={searchParams} />
    </Suspense>
  );
}

async function BoardPage({ searchParams }: Pick<PageProps<"/braden">, "searchParams">) {
  const [{ projekt, arende }] = await Promise.all([searchParams, connection()]);
  const [projects, people, role, me] = await Promise.all([getProjects(), getPeople(), getMyRole(), getCurrentProfile()]);
  // Alltid ett specifikt projekt: det i adressen, annars det du var på senast, annars det första
  const last = (await cookies()).get("braden_projekt")?.value;
  const current = projects.find((p) => p.id === projekt) ?? projects.find((p) => p.id === last) ?? projects[0] ?? null;
  const [view, openRef, settings] = await Promise.all([
    current ? getBoardView(current.id) : Promise.resolve(null),
    typeof arende === "string" ? getTaskRef(arende) : Promise.resolve(null),
    current ? getProject(current.id) : Promise.resolve(null),
  ]);

  return (
    <div className="flex h-full flex-col page">
      {current && <ProjectSwitcher projects={projects} currentId={current.id} />}

      {!current || !view || view.columns.length === 0 ? (
        <div className="max-w-xl rounded-xl border border-line bg-surface p-8">
          <p className="text-ink-2">Det finns inget bräde än.</p>
          <p className="mt-2 text-muted">
            Varje projekt får ett eget bräde automatiskt.{" "}
            <Link href="/projekt" className="text-primary hover:underline">
              Skapa ett projekt
            </Link>
            .
          </p>
        </div>
      ) : (
        <KanbanBoard
          key={`${current.id}-${openRef?.id ?? ""}`}
          columns={view.columns}
          cards={view.cards}
          projectId={current.id}
          projects={projects}
          people={people}
          epics={view.epics}
          activeSprint={view.activeSprint}
          plannedSprint={view.plannedSprint ?? null}
          sprintCount={view.sprintCount}
          canManageSprint={role === "admin" || role === "projektledare" || role === "medarbetare"}
          workMode={settings?.work_mode ?? "sprint"}
          meId={me?.id ?? null}
          initialOpen={openRef}
          todayISO={todayInTz(await getTimeZone())}
          locale={await getLocale()}
        />
      )}
    </div>
  );
}
