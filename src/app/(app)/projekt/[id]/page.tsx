import { Suspense } from "react";
import { ListSkeleton } from "@/components/Skeletons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, KanbanSquare } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getMyRole, getPeople } from "@/lib/data/people";
import { getBoardView, getProject } from "@/lib/data/projects";
import { getProjectDocuments, getProjectDriveFiles, getProjectMembers, getProjectSprints, getSubprojects } from "@/lib/data/projectExtras";
import { getProjectNotes } from "@/lib/data/notes";
import { releaseNotesEnabled } from "@/lib/releaseNotes";
import { PausedBadge } from "../ProjectSearchList";
import { ProjectSettingsButton } from "./ProjectSettings";
import { getReleases, getReleaseTasks } from "@/lib/data/releases";
import { getCurrentProfile } from "@/lib/auth";
import { todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { EpicManager } from "./EpicManager";
import { NewTask } from "./NewTask";
import { ProjectDocuments } from "./ProjectDocuments";
import { ProjectMembers } from "./ProjectMembers";
import { Releases } from "./Releases";
import { ProjectName } from "./ProjectName";
import { ProjectTasks } from "./ProjectTasks";
import { Notice } from "@/components/Notice";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page({ params, searchParams }: PageProps<"/projekt/[id]">) {
  return (
    <div className="page">
      <Link href="/projekt" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-ink">
        <ArrowLeft size={14} />
        Alla projekt
      </Link>
      <Suspense fallback={<ListSkeleton header={false} />}>
        <ProjectView params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProjectView({ params, searchParams }: Pick<PageProps<"/projekt/[id]">, "params" | "searchParams">) {
  const [{ id }, { flik }] = await Promise.all([params, searchParams, connection()]);
  const TABS = ["arenden", "epics", "releaser", "dokument", "anvandare"] as const;
  const tab = TABS.find((t) => t === flik) ?? "arenden";
  const [project, view, people, role, me, sprints, members, documents, releaseTasks, subprojects] = await Promise.all([
    getProject(id),
    getBoardView(id, { includeClosedSprints: true }),
    getPeople(),
    getMyRole(),
    getCurrentProfile(),
    getProjectSprints(id),
    getProjectMembers(id),
    getProjectDocuments(id),
    getReleaseTasks(id),
    getSubprojects(id),
  ]);
  if (!project) notFound();
  const [releases, drive, claudeNotes, notes] = await Promise.all([
    getReleases(id, releaseTasks),
    tab === "dokument" ? getProjectDriveFiles(project.drive_folder_id) : Promise.resolve(null),
    tab === "releaser" ? releaseNotesEnabled() : Promise.resolve(false),
    getProjectNotes(id),
  ]);
  const isAdmin = role === "admin";
  const canEdit = role === "admin" || role === "projektledare" || role === "medarbetare";
  const paused = project.status === "pausat";
  const suggestedEnd = todayInTz(await getTimeZone(), sprints.active ? 27 : 13); // två veckor (efter den pågående, om det finns en)
  const nameOf = (pid: string | null) => {
    const p = people.find((x) => x.id === pid);
    return p ? (p.full_name ?? p.email) : null;
  };
  const manager = nameOf(project.project_manager_id);
  const openCount = view.cards.filter((c) => c.status !== "done").length;

  return (
    <>
      <header className="flex items-end justify-between gap-4 pb-8">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {project.code && <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{project.code}</p>}
            {paused && <PausedBadge />}
          </div>
          <ProjectName key={project.name} projectId={project.id} name={project.name} canEdit={canEdit} />
          {(manager || !project.billable || project.work_mode === "continuous") && (
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              {manager && (
                <span>
                  Projektledare <span className="text-ink-2">{manager}</span>
                </span>
              )}
              {project.work_mode === "continuous" && <span>Löpande arbete</span>}
              {!project.billable && <span>Ej debiterbart</span>}
            </p>
          )}
        </div>
        {!paused && (
          <Link
            href={`/braden?projekt=${project.id}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 transition-colors hover:bg-subtle hover:text-ink"
          >
            <KanbanSquare size={16} />
            Visa bräde
          </Link>
        )}
        {isAdmin && <ProjectSettingsButton project={project} people={people} subprojects={subprojects} />}
      </header>

      {paused && (
        <Notice tone="warning" title="Projektet är pausat" className="mb-6">
          Det syns inte på bräden, i veckoplanen eller i tidrapporteringen förrän det är aktivt igen.
        </Notice>
      )}

      <nav aria-label="Projekt" className="mb-8 flex gap-6 border-b border-line">
        {[
          { key: "arenden", label: "Ärenden", count: openCount, href: `/projekt/${project.id}` },
          { key: "epics", label: "Epics", count: view.epics.length, href: `/projekt/${project.id}?flik=epics` },
          { key: "releaser", label: "Releaser", count: releases.length, href: `/projekt/${project.id}?flik=releaser` },
          { key: "dokument", label: "Dokument", count: documents.length + notes.length || null, href: `/projekt/${project.id}?flik=dokument` },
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

      <div>
        {tab === "arenden" && (
          <>
            <NewTask projectId={project.id} people={people} meId={me?.id ?? null} />
            <ProjectTasks
              projectId={project.id}
              meId={me?.id ?? null}
              cards={view.cards}
              epics={view.epics}
              people={people}
              sprints={sprints}
              workMode={project.work_mode}
              sprintCount={view.sprintCount}
              suggestedEnd={suggestedEnd}
            />
          </>
        )}
        {tab === "releaser" && (
          <Releases
            projectId={project.id}
            releases={releases}
            tasks={releaseTasks}
            activeSprintTaskIds={view.cards.filter((c) => sprints.active && c.sprint_id === sprints.active.id).map((c) => c.id)}
            claudeEnabled={claudeNotes}
          />
        )}
        {tab === "dokument" && <ProjectDocuments projectId={project.id} documents={documents} notes={notes} drive={drive} driveFolder={project.drive_folder_id ? { id: project.drive_folder_id, name: project.drive_folder_name } : null} />}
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
