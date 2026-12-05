import { Suspense } from "react";
import { connection } from "next/server";
import { ListSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getPeople } from "@/lib/data/people";
import { getProjects } from "@/lib/data/projects";
import { getNotes } from "@/lib/data/notes";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { NotesView } from "./NotesView";

export const metadata = { title: "Anteckningar · Hilltop" };

export default function Page({ searchParams }: PageProps<"/anteckningar">) {
  return (
    <Suspense fallback={<div className="page"><ListSkeleton rows={5} /></div>}>
      <Notes searchParams={searchParams} />
    </Suspense>
  );
}

async function Notes({ searchParams }: Pick<PageProps<"/anteckningar">, "searchParams">) {
  const [{ anteckning }] = await Promise.all([searchParams, connection()]);
  const [me, people, projects, notes] = await Promise.all([getCurrentProfile(), getPeople(), getProjects(), getNotes()]);
  return (
    <div className="page">
      <NotesView
        initial={notes}
        people={people}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        meId={me?.id ?? ""}
        meName={me?.full_name ?? me?.email ?? null}
        demo={!isSupabaseConfigured}
        openId={typeof anteckning === "string" ? anteckning : null}
      />
    </div>
  );
}
