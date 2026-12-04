import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, KanbanSquare } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getMyRole, getPeople } from "@/lib/data/people";
import { getBoardView, getProject } from "@/lib/data/projects";
import { getProjectDocuments, getProjectMembers, getSprintPlan } from "@/lib/data/projectExtras";
import { getReleases, getReleaseTasks } from "@/lib/data/releases";
import { getCurrentProfile } from "@/lib/auth";
import { isoDaysFromToday } from "@/lib/week";
import { EpicManager } from "./EpicManager";
import { NewTask } from "./NewTask";
import { ProjectDocuments } from "./ProjectDocuments";
import { ProjectMembers } from "./ProjectMembers";
import { Releases } from "./Releases";
import { SprintPlanner } from "./SprintPlanner";
import { ProjectName } from "./ProjectName";
import { ProjectBillable } from "./ProjectBillable";
import { ProjectTasks } from "./ProjectTasks";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page({ params, searchParams }: PageProps<"/projekt/[id]">) {
  return (
    <div className="page">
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
  const TABS = ["arenden", "backlog", "epics", "releaser", "dokument", "anvandare"] as const;
  const tab = TABS.find((t) => t === flik) ?? "arenden";
  const [project, view, people, role, me, plan, members, documents, releaseTasks] = await Promise.all([
    getProject(id),
    getBoardView(id, { includeClosedSprints: true }),
    getPeople(),
    getMyRole(),
    getCurrentProfile(),
    tab === "backlog" ? getSprintPlan(id) : null,
    getProjectMembers(id),
    getProjectDocuments(id),
    getReleaseTasks(id),
  ]);
  if (!project) notFound();
  const releases = await getReleases(id, releaseTasks);
  const canEdit = role === "admin" || role === "projektledare" || role === "medarbetare";
  const suggestedEnd = isoDaysFromToday(plan?.active ? 27 : 13); // två veckor (efter den pågående, om det finns en)

  return (
    <>
      <header className="flex items-end justify-between gap-4 pb-8">
        <div className="min-w-0 flex-1">
          {project.code && <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{project.code}</p>}
          <ProjectName key={project.name} projectId={project.id} name={project.name} canEdit={canEdit} />
        </div>
        {(role === "admin" || role === "projektledare") && <ProjectBillable projectId={project.id} billable={project.billable !== false} />}
        <Link
          href={`/braden?projekt=${project.id}`}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 transition-colors hover:bg-subtle hover:text-ink"
        >
          <KanbanSquare size={16} />
          Visa bräde
        </Link>
      </header>

      <nav aria-label="Projekt" className="mb-8 flex max-w-6xl gap-6 border-b border-line">
        {[
          { key: "arenden", label: "Ärenden", count: view.cards.length, href: `/projekt/${project.id}` },
          { key: "backlog", label: "Backlog", count: null, href: `/projekt/${project.id}?flik=backlog` },
          { key: "epics", label: "Epics", count: view.epics.length, href: `/projekt/${project.id}?flik=epics` },
          { key: "releaser", label: "Releaser", count: releases.length, href: `/projekt/${project.id}?flik=releaser` },
          { key: "dokument", label: "Dokument", count: documents.length, href: `/projekt/${project.id}?flik=dokument` },
          { key: "anvandare", label: "Användare", count: members.members.length, href: `/projekt/${project.id}?flik=anvandare` },
        ].map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === tab ? "page" : undefined}
            className={`-mb-px border-b-2 pb-2.5 text-sm transition-colors ${
              t.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label} {t.count != null && <span className="text-xs text-muted">{t.count}</span>}
          </Link>
        ))}
      </nav>

      <div className="max-w-6xl">
        {tab === "arenden" && (
          <>
            <NewTask projectId={project.id} people={people} meId={me?.id ?? null} />
            <ProjectTasks projectId={project.id} meId={me?.id ?? null} cards={view.cards} epics={view.epics} people={people} />
          </>
        )}
        {tab === "backlog" && plan && (
          <SprintPlanner projectId={project.id} plan={plan} people={people} sprintCount={view.sprintCount} suggestedEnd={suggestedEnd} />
        )}
        {tab === "releaser" && <Releases projectId={project.id} releases={releases} tasks={releaseTasks} />}
        {tab === "dokument" && <ProjectDocuments projectId={project.id} documents={documents} />}
        {tab === "anvandare" && <ProjectMembers projectId={project.id} members={members.members} others={members.others} meId={me?.id ?? null} />}
        {tab === "epics" && (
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
