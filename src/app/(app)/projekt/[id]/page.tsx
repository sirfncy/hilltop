import { KanbanBoard } from "../../braden/KanbanBoard";
import { getTaskRef } from "@/lib/data/projectExtras";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { getLocale, getT } from "@/lib/locale";
import { Suspense } from "react";
import { ProjectPageSkeleton } from "@/components/RouteSkeleton";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getMyRole, getPeople } from "@/lib/data/people";
import { getBoardView, getProject, isProjectStarred } from "@/lib/data/projects";
import { ProjectIcon, ProjectIconUpload } from "@/components/ProjectIcon";
import { StarButton } from "./StarButton";
import { getProjectDocuments, getProjectDriveFiles, getProjectMembers, getProjectSprints, getSubprojects } from "@/lib/data/projectExtras";
import { getProjectNotes } from "@/lib/data/notes";
import { PausedBadge } from "../ProjectSearchList";
import { ProjectSettingsButton } from "./ProjectSettings";
import { getReleases, getReleaseTasks } from "@/lib/data/releases";
import { getCurrentProfile } from "@/lib/auth";
import { EpicManager } from "./EpicManager";
import { ProjectDocuments } from "./ProjectDocuments";
import { ProjectMembers } from "./ProjectMembers";
import { Releases } from "./Releases";
import { ProjectName } from "./ProjectName";
import { ProjectTasks } from "./ProjectTasks";
import { CustomerSupport } from "./CustomerSupport";
import { getCustomerSupport } from "@/lib/data/support";
import { Notice } from "@/components/Notice";
import { LinkSpinner } from "@/components/Spinner";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page({ params, searchParams }: PageProps<"/projekt/[id]">) {
  return (
    <div className="page">
      <Suspense fallback={<ProjectPageSkeleton />}>
        <ProjectView params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProjectView({ params, searchParams }: Pick<PageProps<"/projekt/[id]">, "params" | "searchParams">) {
  const [{ id }, { flik, arende }] = await Promise.all([params, searchParams, connection()]);
  const tr = await getT();
  const TABS = ["bradet", "backlog", "avslutade", "epics", "releaser", "dokument", "anvandare", "support"] as const;
  const tab = TABS.find((t) => t === flik) ?? "bradet";
  const [project, view, allPeople, role, me, sprints, members, documents, releaseTasks, subprojects] = await Promise.all([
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
  const [releases, drive, notes] = await Promise.all([
    getReleases(id, releaseTasks),
    getProjectDriveFiles(project.drive_folder_id),
    getProjectNotes(id),
  ]);
  // Kunder kan bara tilldela personer som är med i projektet
  const people = me?.user_type === "kund" ? allPeople.filter((p) => members.members.some((m) => m.id === p.id)) : allPeople;
  const isCustomer = me?.user_type === "kund";
  // Kundens supportsida (anställda har Support i huvudmenyn)
  const support = tab === "support" && isCustomer ? await getCustomerSupport(id) : null;
  const starred = isCustomer ? false : await isProjectStarred(id);
  const canEdit = role === "admin" || role === "projektledare" || role === "medarbetare";
  const canSeeSettings = role === "admin" || role === "projektledare";
  const paused = project.status === "pausat";
  const openCount = view.cards.filter((c) => c.status !== "done").length;
  const doneCount = view.cards.length - openCount;
  // Brädet visar bara den aktiva sprinten, så det hämtas separat (och bara när fliken är öppen)
  const [board, openRef] =
    tab === "bradet"
      ? await Promise.all([getBoardView(id), typeof arende === "string" ? getTaskRef(arende) : Promise.resolve(null)])
      : [null, null];

  return (
    <>
      <header className="flex items-center justify-between gap-4 pb-8">
        <div className="min-w-0 flex-1">
          {paused && (
            <div className="flex items-center gap-2">
              <PausedBadge />
            </div>
          )}
          <div className="flex items-center gap-3">
            {!isCustomer && (canEdit && me ? <ProjectIconUpload projectId={project.id} userId={me.id} name={project.name} src={project.icon_url} /> : <ProjectIcon name={project.name} src={project.icon_url} size="lg" />)}
            <ProjectName key={project.name} projectId={project.id} name={project.name} canEdit={canEdit} />
            {!isCustomer && <StarButton projectId={project.id} name={project.name} starred={starred} />}
          </div>
        </div>
        {canSeeSettings && <ProjectSettingsButton project={project} people={people} subprojects={subprojects} />}
      </header>

      {paused && (
        <Notice tone="warning" title={tr("Projektet är pausat")} className="mb-6">
          {tr("Det syns inte på bräden, i veckoplanen eller i tidrapporteringen förrän det är aktivt igen.")}
        </Notice>
      )}

      {/* Kunder har flikarna i sidomenyn (CustomerSidebar) */}
      {me?.user_type !== "kund" && <nav aria-label={tr("Projekt")} className="mb-8 flex gap-6 border-b border-line">
        {[
          { key: "bradet", label: tr("Brädet"), count: null, href: `/projekt/${project.id}` },
          { key: "backlog", label: tr("Backlog"), count: openCount, href: `/projekt/${project.id}?flik=backlog` },
          { key: "avslutade", label: tr("Avslutade"), count: doneCount || null, href: `/projekt/${project.id}?flik=avslutade` },
          { key: "epics", label: tr("Epics"), count: view.epics.length, href: `/projekt/${project.id}?flik=epics` },
          { key: "releaser", label: tr("Releaser"), count: releases.length, href: `/projekt/${project.id}?flik=releaser` },
          { key: "dokument", label: tr("Dokument"), count: documents.length + notes.length + (drive?.files.length ?? 0) || null, href: `/projekt/${project.id}?flik=dokument` },
          { key: "anvandare", label: tr("Användare"), count: members.members.length, href: `/projekt/${project.id}?flik=anvandare` },
        ].map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === tab ? "page" : undefined}
            className={`-mb-px rounded-none inline-flex items-center gap-1.5 border-b-[3px] pb-2.5 text-sm transition-colors ${
              t.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            <LinkSpinner size={14}>
              {t.label} {t.count != null && <span className="text-xs text-muted">{t.count}</span>}
            </LinkSpinner>
          </Link>
        ))}
      </nav>}

      <div className={me?.user_type === "kund" ? "pt-2" : undefined}>
        {tab === "bradet" && board && (
          <div className="flex h-[calc(100dvh-14rem)] min-h-[30rem] flex-col">
            {board.columns.length === 0 ? (
              <p className="max-w-xl rounded-xl border border-line bg-surface p-8 text-ink-2">{tr("Det finns inget bräde än.")}</p>
            ) : (
              <KanbanBoard
                key={openRef?.id ?? "board"}
                columns={board.columns}
                cards={board.cards}
                projectId={project.id}
                projects={[{ id: project.id, name: project.name, code: project.code }]}
                people={people}
                epics={board.epics}
                activeSprint={board.activeSprint}
                plannedSprint={board.plannedSprint ?? null}
                sprintCount={board.sprintCount}
                canManageSprint={canEdit && !isCustomer}
                canLogTime={canEdit}
                workMode={project.work_mode}
                meId={me?.id ?? null}
                initialOpen={openRef}
                todayISO={todayInTz(await getTimeZone())}
                locale={await getLocale()}
              />
            )}
          </div>
        )}
        {(tab === "backlog" || tab === "avslutade") && (
          <>
            <ProjectTasks
              mode={tab}
              projectId={project.id}
              meId={me?.id ?? null}
              cards={view.cards}
              epics={view.epics}
              people={people}
              sprints={sprints}
              workMode={project.work_mode}
              sprintCount={view.sprintCount}
              canManageSprint={canEdit && !isCustomer}
            />
          </>
        )}
        {support && (
          <CustomerSupport
            projectId={project.id}
            tickets={support.tickets}
            settings={support.settings}
            people={people}
            meId={me?.id ?? null}
            initialOpenId={typeof arende === "string" ? arende : null}
          />
        )}
        {tab === "support" && !isCustomer && (
          <p className="text-sm text-ink-2">
            <Link href="/support" className="text-primary underline-offset-2 hover:underline">
              {tr("Supportärenden hanteras under Support i menyn.")}
            </Link>
          </p>
        )}
        {tab === "releaser" && (
          <Releases
            projectId={project.id}
            releases={releases}
            tasks={releaseTasks}
            activeSprintTaskIds={view.cards.filter((c) => sprints.active && c.sprint_id === sprints.active.id).map((c) => c.id)}
            canManage={!isCustomer}
          />
        )}
        {tab === "dokument" && <ProjectDocuments projectId={project.id} documents={documents} notes={notes} drive={drive} driveFolder={project.drive_folder_id ? { id: project.drive_folder_id, name: project.drive_folder_name } : null} />}
        {tab === "anvandare" && <ProjectMembers projectId={project.id} members={members.members} others={members.others} meId={me?.id ?? null} canManage={me?.user_type !== "kund"} />}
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
