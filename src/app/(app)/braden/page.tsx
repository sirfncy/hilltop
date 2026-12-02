import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getMyRole, getPeople } from "@/lib/data/people";
import { getBoardView, getProjects } from "@/lib/data/projects";
import { KanbanBoard } from "./KanbanBoard";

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
    <div className="flex h-full flex-col px-10 py-10">
      <PageHeader eyebrow="Bräden" title="Laddar…" />
      <div className="flex flex-1 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="w-72 shrink-0 animate-pulse rounded-xl bg-subtle" />
        ))}
      </div>
    </div>
  );
}

async function BoardPage({ searchParams }: Pick<PageProps<"/braden">, "searchParams">) {
  const { projekt } = await searchParams;
  const [projects, people, role] = await Promise.all([getProjects(), getPeople(), getMyRole()]);
  const current = projects.find((p) => p.id === projekt) ?? null;
  const view = await getBoardView(current?.id ?? null);

  return (
    <div className="flex h-full flex-col px-10 py-10">
      <PageHeader eyebrow={current?.code ?? "Bräden"} title={current?.name ?? "Alla projekt"} />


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
          key={current?.id ?? "all"}
          columns={view.columns}
          cards={view.cards}
          projectId={current?.id ?? null}
          projects={projects}
          people={people}
          epics={view.epics}
          activeSprint={view.activeSprint}
          sprintCount={view.sprintCount}
          canManageSprint={role === "admin" || role === "projektledare"}
        />
      )}
    </div>
  );
}
