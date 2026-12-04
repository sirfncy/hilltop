import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/PageHeader";
import { ListSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getMyWork } from "@/lib/data/myWork";
import { getPeople } from "@/lib/data/people";
import { MyWorkList } from "./MyWorkList";
import { PersonSwitcher } from "./PersonSwitcher";

export const metadata = { title: "Mitt arbete · Hilltop" };

export default function Page({ searchParams }: PageProps<"/mitt-arbete">) {
  return (
    <Suspense fallback={<div className="page"><ListSkeleton rows={6} /></div>}>
      <MyWork searchParams={searchParams} />
    </Suspense>
  );
}

async function MyWork({ searchParams }: Pick<PageProps<"/mitt-arbete">, "searchParams">) {
  const [{ person }] = await Promise.all([searchParams, connection()]);
  const [me, people] = await Promise.all([getCurrentProfile(), getPeople()]);
  const isLead = me?.role === "admin" || me?.role === "projektledare";
  // Bara projektledare/admin får titta på andras arbete
  const viewed = isLead && typeof person === "string" ? people.find((p) => p.id === person) : undefined;
  const userId = viewed?.id ?? me?.id ?? "";
  const { cards, epics } = userId ? await getMyWork(userId) : { cards: [], epics: [] };

  return (
    <div className="page">
      <PageHeader
        title="Mitt arbete"
        actions={isLead && <PersonSwitcher people={people} value={viewed?.id ?? ""} />}
      />
      <MyWorkList key={userId} cards={cards} epics={epics} people={people} meId={me?.id ?? null} />
    </div>
  );
}
