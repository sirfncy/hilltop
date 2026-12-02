import { Suspense } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { getCurrentProfile } from "@/lib/auth";
import { getProjects } from "@/lib/data/projects";
import { NewProject } from "./NewProject";

export const metadata = { title: "Projekt · Hilltop" };

export default function Page() {
  return (
    <div className="px-10 py-10">
      <Suspense fallback={<PageHeader title="Projekt" />}>
        <ProjectList />
      </Suspense>
    </div>
  );
}

async function ProjectList() {
  const [projects, profile] = await Promise.all([getProjects(), getCurrentProfile()]);
  const canCreate = profile?.role === "admin" || profile?.role === "projektledare";

  return (
    <>
      <PageHeader title="Projekt" actions={canCreate && <NewProject />} />

      {projects.length === 0 ? (
        <div className="max-w-xl rounded-xl border border-line bg-surface p-8 text-ink-2">
          Inga projekt än.{canCreate && " Skapa det första med knappen ovan."}
        </div>
      ) : (
        <ul className="max-w-3xl divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {projects.map((p) => (
            <li key={p.id}>
              <Link href={`/projekt/${p.id}`} className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-subtle">
                <span className="w-16 shrink-0 text-xs font-medium tracking-wide text-muted">{p.code ?? "–"}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                <ChevronRight size={16} className="text-line-strong" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
