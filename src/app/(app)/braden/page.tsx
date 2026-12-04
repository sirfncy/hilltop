import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { PageHeader } from "@/components/PageHeader";
import { getMyRole, getPeople } from "@/lib/data/people";
import { getCurrentProfile } from "@/lib/auth";
import { getBoardView, getProject, getProjects } from "@/lib/data/projects";
import { getTaskRef } from "@/lib/data/projectExtras";
import { KanbanBoard } from "./KanbanBoard";
import { ProjectSwitcher } from "./ProjectSwitcher";

export const metadata = { title: "Bräden · Hilltop" };

export default function Page({ searchParams }: PageProps<"/braden">) {
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <BoardPage searchParams={searchParams} />
    </Suspense>
  );
}

function BoardSkeleton() {
  return (
    <div className="flex h-full flex-col page">
      <PageHeader title="Laddar…" />
      <div className="flex flex-1 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="w-72 shrink-0 animate-pulse rounded-xl bg-subtle" />
        ))}
      </div>
    </div>
  );
}

async function BoardPage({ searchParams }: Pick<PageProps<"/braden">, "searchParams">) {
  const [{ projekt, arende }] = await Promise.all([searchParams, connection()]);
  const [projects, people, role, me] = await Promise.all([getProjects(), getPeople(), getMyRole(), getCurrentProfile()]);
  const current = projects.find((p) => p.id === projekt) ?? null;
  const [view, openRef, settings] = await Promise.all([
    getBoardView(current?.id ?? null),
    typeof arende === "string" ? getTaskRef(arende) : Promise.resolve(null),
    current ? getProject(current.id) : Promise.resolve(null),
  ]);

  return (
    <div className="flex h-full flex-col page">
      <ProjectSwitcher projects={projects} currentId={current?.id ?? null} />


      {view.columns.length === 0 ? (
        <div className="max-w-xl rounded-xl border border-line bg-surface p-8">
          <p className="text-ink-2">Det finns inga bräden än.</p>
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
          key={`${current?.id ?? "all"}-${openRef?.id ?? ""}`}
          columns={view.columns}
          cards={view.cards}
          projectId={current?.id ?? null}
          projects={projects}
          people={people}
          epics={view.epics}
          activeSprint={view.activeSprint}
          sprintCount={view.sprintCount}
          canManageSprint={role === "admin" || role === "projektledare" || role === "medarbetare"}
          workMode={settings?.work_mode ?? "sprint"}
          meId={me?.id ?? null}
          initialOpen={openRef}
          todayISO={new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" })}
        />
      )}
    </div>
  );
}
