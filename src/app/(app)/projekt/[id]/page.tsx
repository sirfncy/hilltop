import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, KanbanSquare } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getMyRole, getPeople } from "@/lib/data/people";
import { getBoardView, getProject } from "@/lib/data/projects";
import { EpicManager } from "./EpicManager";
import { NewTask } from "./NewTask";
import { ProjectName } from "./ProjectName";
import { ProjectTasks } from "./ProjectTasks";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page({ params, searchParams }: PageProps<"/projekt/[id]">) {
  return (
    <div className="px-10 py-10">
      <Link href="/projekt" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
        <ArrowLeft size={14} />
        Alla projekt
      </Link>
      <Suspense fallback={<PageHeader title="Laddar…" />}>
        <ProjectView params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProjectView({ params, searchParams }: Pick<PageProps<"/projekt/[id]">, "params" | "searchParams">) {
  const [{ id }, { flik }] = await Promise.all([params, searchParams]);
  const tab = flik === "epics" ? "epics" : "arenden";
  const [project, view, people, role] = await Promise.all([
    getProject(id),
    getBoardView(id, { includeClosedSprints: true }),
    getPeople(),
    getMyRole(),
  ]);
  if (!project) notFound();
  const canEdit = role === "admin" || role === "projektledare";

  return (
    <>
      <header className="flex items-end justify-between gap-4 pb-8">
        <div className="min-w-0 flex-1">
          {project.code && <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{project.code}</p>}
          <ProjectName key={project.name} projectId={project.id} name={project.name} canEdit={canEdit} />
        </div>
        <Link
          href={`/braden?projekt=${project.id}`}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 transition-colors hover:bg-subtle hover:text-ink"
        >
          <KanbanSquare size={16} />
          Visa bräde
        </Link>
      </header>

      <nav aria-label="Projekt" className="mb-8 flex max-w-3xl gap-6 border-b border-line">
        {[
          { key: "arenden", label: "Ärenden", count: view.cards.length, href: `/projekt/${project.id}` },
          { key: "epics", label: "Epics", count: view.epics.length, href: `/projekt/${project.id}?flik=epics` },
        ].map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === tab ? "page" : undefined}
            className={`-mb-px border-b-2 pb-2.5 text-sm transition-colors ${
              t.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label} <span className="text-xs text-muted">{t.count}</span>
          </Link>
        ))}
      </nav>

      <div className="max-w-3xl">
        {tab === "arenden" ? (
          <>
            <NewTask projectId={project.id} />
            <ProjectTasks projectId={project.id} cards={view.cards} epics={view.epics} people={people} />
          </>
        ) : (
          <EpicManager
            projectId={project.id}
            epics={view.epics}
            counts={view.cards.reduce<Record<string, number>>((acc, c) => {
              if (c.epic_id) acc[c.epic_id] = (acc[c.epic_id] ?? 0) + 1;
              return acc;
            }, {})}
            canEdit={canEdit}
          />
        )}
      </div>
    </>
  );
}
