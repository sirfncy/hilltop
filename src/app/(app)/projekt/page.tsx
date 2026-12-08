import { Suspense } from "react";
import { ProjectsSkeleton } from "@/components/Skeletons";
import { PageHeader } from "@/components/PageHeader";
import { getCurrentProfile } from "@/lib/auth";
import { getProjects } from "@/lib/data/projects";
import { NewProject } from "./NewProject";
import { ProjectSearchList } from "./ProjectSearchList";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page() {
  return (
    <div className="page">
      <Suspense fallback={<ProjectsSkeleton />}>
        <ProjectList />
      </Suspense>
    </div>
  );
}

async function ProjectList() {
  const [projects, profile] = await Promise.all([getProjects({ includePaused: true }), getCurrentProfile()]);
  const canCreate = Boolean(profile) && profile?.user_type !== "kund"; // anställda kan skapa projekt (och blir medlem i dem), kunder inte

  return (
    <>
      <PageHeader title="Projekt" actions={canCreate && <NewProject />} />

      {projects.length === 0 ? (
        <div className="max-w-xl rounded-xl border border-line bg-surface p-8 text-ink-2">
          Inga projekt än.{canCreate && " Skapa det första med knappen ovan."}
        </div>
      ) : (
        <ProjectSearchList projects={projects} showIcons={profile?.user_type !== "kund"} />
      )}
    </>
  );
}
