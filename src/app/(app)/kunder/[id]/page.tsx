import { KanbanBoard } from "../../braden/KanbanBoard";
import { getTaskRef } from "@/lib/data/projectExtras";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { getLocale, getT } from "@/lib/locale";
import { Suspense } from "react";
import { ProjectPageSkeleton } from "@/components/RouteSkeleton";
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
import { claudeEnabled } from "@/lib/ai/claude";
import { ProjectName } from "./ProjectName";
import { ProjectTasks } from "./ProjectTasks";
import { CustomerSupport } from "./CustomerSupport";
import { getCustomerSupport } from "@/lib/data/support";
import { Notice } from "@/components/Notice";
import { PageTabs } from "@/components/PageTabs";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page({ params, searchParams }: PageProps<"/kunder/[id]">) {
  return (
    <div className="page">
      <Suspense fallback={<ProjectPageSkeleton />}>
        <ProjectView params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ProjectView({ params, searchParams }: Pick<PageProps<"/kunder/[id]">, "params" | "searchParams">) {
  const [{ id }, { flik, arende, ny, release: openRelease }] = await Promise.all([params, searchParams, connection()]);
  const tr = await getT();
  const TABS = ["bradet", "backlog", "avslutade", "epics", "releaser", "dokument", "anvandare", "support"] as const;
  const requested = TABS.find((t) => t === flik) ?? "bradet";
  // Allt hämtas samtidigt. Releaserna behöver sina ärenden, så den hämtningen delas.
  const releaseTasksPromise = getReleaseTasks(id);
  const [project, view, allPeople, role, me, sprints, members, documents, releaseTasks, subprojects, releases, notes, isStarred, openRef] = await Promise.all([
    getProject(id),
    getBoardView(id, { includeClosedSprints: true }),
    getPeople(),
    getMyRole(),
    getCurrentProfile(),
    getProjectSprints(id),
    getProjectMembers(id),
    getProjectDocuments(id),
    releaseTasksPromise,
    getSubprojects(id),
    getReleases(id, releaseTasksPromise),
    getProjectNotes(id),
    isProjectStarred(id),
    requested !== "support" && requested !== "bradet" ? null : typeof arende === "string" ? getTaskRef(arende) : null,
  ]);
  if (!project) notFound();
  // Drive-mappen kan vara stor och långsam att läsa: den hämtas bara på fliken Dokument, och där
  // visas fliken direkt medan filerna strömmar in (sidan väntar inte på Google).
  const drive = requested === "dokument" ? getProjectDriveFiles(project.drive_folder_id) : null;
  // Kunder kan bara tilldela personer som är med i projektet
  const people = me?.user_type === "kund" ? allPeople.filter((p) => members.members.some((m) => m.id === p.id)) : allPeople;
  const isCustomer = me?.user_type === "kund";
  // Supportfliken finns bara för kunder – teamet har Support i huvudmenyn
  // … och bara när supporten är påslagen för kunden
  const tab = requested === "support" && (!isCustomer || !project.support_enabled) ? "bradet" : requested;
  // Kundens supportsida (anställda har Support i huvudmenyn)
  const support = tab === "support" && isCustomer ? await getCustomerSupport(id) : null;
  const starred = !isCustomer && isStarred;
  const canEdit = role === "admin" || role === "projektledare" || role === "medarbetare";
  // Kunder ser aldrig kundens inställningar, oavsett roll
  const canSeeSettings = !isCustomer && (role === "admin" || role === "projektledare");
  const paused = project.status === "pausat";
  const open = view.cards.filter((c) => c.status !== "done");
  const doneCount = view.cards.length - open.length;
  // Backlog-siffran räknar inte det som ligger på brädet (aktiva sprinten, eller "på brädet" i löpande projekt)
  const onBoard = (c: (typeof open)[number]) =>
    project.work_mode === "continuous" ? !c.in_backlog : Boolean(sprints.active && c.sprint_id === sprints.active.id);
  const openCount = open.filter((c) => !onBoard(c)).length;
  // Brädet visar bara den aktiva sprinten: samma ärenden som ovan, utan det som inte ligger på brädet
  const onBoardIds = new Set(view.onBoardIds);
  const board = tab === "bradet" ? { ...view, cards: view.cards.filter((c) => onBoardIds.has(c.id)) } : null;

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
            <ProjectName key={project.name} projectId={project.id} name={project.name} canEdit={canEdit && !isCustomer} />
            {!isCustomer && <StarButton projectId={project.id} name={project.name} starred={starred} />}
          </div>
        </div>
        {canSeeSettings && <ProjectSettingsButton project={project} people={people} subprojects={subprojects} openNow={ny === "1"} />}
      </header>

      {paused && (
        <Notice tone="warning" title={tr("Projektet är pausat")} className="mb-6">
          {tr("Det syns inte på bräden, i veckoplanen eller i tidrapporteringen förrän det är aktivt igen.")}
        </Notice>
      )}

      {/* Kunder har flikarna i sidomenyn (CustomerSidebar) */}
      {me?.user_type !== "kund" && (
        <PageTabs
          label={tr("Projekt")}
          current={tab}
          tabs={[
            { key: "bradet", label: tr("Brädet"), count: null, href: `/kunder/${project.id}` },
            { key: "backlog", label: tr("Backlog"), count: openCount, href: `/kunder/${project.id}?flik=backlog` },
            { key: "avslutade", label: tr("Avslutade"), count: doneCount || null, href: `/kunder/${project.id}?flik=avslutade` },
            { key: "epics", label: tr("Epics"), count: view.epics.length, href: `/kunder/${project.id}?flik=epics` },
            { key: "releaser", label: tr("Releaser"), count: releases.length, href: `/kunder/${project.id}?flik=releaser` },
            { key: "dokument", label: tr("Dokument"), count: documents.length + notes.length || null, href: `/kunder/${project.id}?flik=dokument` },
            { key: "anvandare", label: tr("Användare"), count: members.members.length, href: `/kunder/${project.id}?flik=anvandare` },
          ]}
        />
      )}

      <div className={me?.user_type === "kund" ? "pt-2" : undefined}>
        {tab === "bradet" && board && (
          <div className="flex h-[calc(100dvh-17.5rem)] min-h-[30rem] flex-col">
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
        {tab === "releaser" && (
          <Releases
            projectId={project.id}
            releases={releases}
            tasks={releaseTasks}
            openId={typeof openRelease === "string" ? openRelease : undefined}
            activeSprintTaskIds={view.cards.filter((c) => sprints.active && c.sprint_id === sprints.active.id).map((c) => c.id)}
            canManage={!isCustomer}
            claude={!isCustomer && (await claudeEnabled())}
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
