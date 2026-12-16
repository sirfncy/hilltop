import { Suspense } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { PageHeader } from "@/components/PageHeader";
import { MyWorkSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getMyWork } from "@/lib/data/myWork";
import { getTodos } from "@/lib/data/inbox";
import { getPeople } from "@/lib/data/people";
import { getProjects } from "@/lib/data/projects";
import { getLocale, getT } from "@/lib/locale";
import { MyWorkList } from "./MyWorkList";
import { PersonSwitcher } from "./PersonSwitcher";
import { TodoList } from "./TodoList";

export const metadata = { title: "Mitt arbete · Hilltop" };

export default function Page({ searchParams }: PageProps<"/mitt-arbete">) {
  return (
    <Suspense fallback={<div className="page"><MyWorkSkeleton /></div>}>
      <MyWork searchParams={searchParams} />
    </Suspense>
  );
}

async function MyWork({ searchParams }: Pick<PageProps<"/mitt-arbete">, "searchParams">) {
  const { person } = await searchParams;
  return <MyWorkContent person={typeof person === "string" ? person : null} />;
}

/** Ditt (eller en kollegas) arbete. Privat cache: kan förhämtas när man för musen över Mitt arbete i menyn. */
async function MyWorkContent({ person }: { person: string | null }) {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(() => renderMyWork({ person }));
}

async function renderMyWork({ person }: { person: string | null }) {
  const [me, people, tr] = await Promise.all([getCurrentProfile(), getPeople(), getT()]);
  const isLead = me?.role === "admin" || me?.role === "projektledare";
  // Bara projektledare/admin får titta på andras arbete. Otilldelade ärenden hittas på kundens bräde.
  const viewed = isLead && person ? people.find((p) => p.id === person) : undefined;
  const userId = viewed?.id ?? me?.id ?? "";
  const other = Boolean(viewed);
  // Ärenden, snabbuppgifter och projekt hämtas samtidigt.
  // Snabbuppgifter är privata: de visas bara på din egen sida
  const [{ cards, epics }, [todos, projects, locale]] = await Promise.all([
    userId ? getMyWork(userId) : { cards: [], epics: [] },
    other ? ([null, [], "sv"] as const) : Promise.all([getTodos().catch(() => []), getProjects(), getLocale()]),
  ]);

  return (
    <div className="page">
      <PageHeader
        title={tr("Mitt arbete")}
        actions={isLead && <PersonSwitcher people={people} value={viewed?.id ?? ""} />}
      />
      {todos && <TodoList initial={todos} projects={projects.map((p) => ({ id: p.id, name: p.name, code: p.code }))} locale={locale} />}
      <MyWorkList key={userId} cards={cards} epics={epics} people={people} meId={me?.id ?? null} />
    </div>
  );
}
