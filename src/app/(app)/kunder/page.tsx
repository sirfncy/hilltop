import { Suspense } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { ProjectsSkeleton } from "@/components/Skeletons";
import { PageHeader } from "@/components/PageHeader";
import { getCurrentProfile } from "@/lib/auth";
import { getT } from "@/lib/locale";
import { getProjects } from "@/lib/data/projects";
import { NewProject } from "./NewProject";
import { ProjectSearchList } from "./ProjectSearchList";

export const metadata = { title: "Kunder · Hilltop" };

export default function Page() {
  return (
    <div className="page">
      <Suspense fallback={<ProjectsSkeleton />}>
        <ProjectList />
      </Suspense>
    </div>
  );
}

/** Kunder. Privat cache: kan förhämtas när man för musen över Kunder i menyn. */
async function ProjectList() {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(renderProjectList);
}

async function renderProjectList() {
  const [projects, profile, tr] = await Promise.all([getProjects(true), getCurrentProfile(), getT()]);
  const canCreate = profile?.role === "admin"; // bara admin kan lägga till nya kunder

  return (
    <>
      <PageHeader title={tr("Kunder")} actions={canCreate && <NewProject />} />

      {projects.length === 0 ? (
        <div className="max-w-xl rounded-xl border border-line bg-surface p-8 text-ink-2">
          {tr("Inga kunder än.")}{canCreate && ` ${tr("Skapa det första med knappen ovan.")}`}
        </div>
      ) : (
        <ProjectSearchList projects={projects} showIcons={profile?.user_type !== "kund"} />
      )}
    </>
  );
}
