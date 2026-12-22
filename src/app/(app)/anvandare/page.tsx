import { Suspense } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { UsersSkeleton } from "@/components/Skeletons";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getCurrentProfile } from "@/lib/auth";
import { getT } from "@/lib/locale";
import { getAllUsers } from "@/lib/settings";
import { getProjects } from "@/lib/data/projects";
import { serviceConfigured } from "@/lib/supabase/service";
import { InvitedList, UserList } from "./AdminUsers";
import { InviteButton } from "./InvitePanel";
import { LinkSpinner } from "@/components/Spinner";

export const metadata = { title: "Användare · Hilltop" };

export default function Page({ searchParams }: PageProps<"/anvandare">) {
  return (
    <div className="page">
      {/* Språket läses ur en cookie, så rubriken måste ligga under Suspense (tom rubrik = samma höjd) */}
      <Suspense fallback={<PageHeader title={"\u00a0"} />}>
        <Header />
      </Suspense>
      <Suspense fallback={<UsersSkeleton />}>
        <Users searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Header() {
  const tr = await getT();
  return (
    <PageHeader
      title={tr("Användare")}
      actions={
        <Suspense fallback={null}>
          <Invite />
        </Suspense>
      }
    />
  );
}

/** Bjud in-knappen med projekten kunder kan kopplas till. */
async function Invite() {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(renderInvite);
}

async function renderInvite() {
  const projects = await getProjects(true);
  return <InviteButton canInvite={serviceConfigured} projects={projects.map((p) => ({ id: p.id, name: p.name }))} />;
}

async function Users({ searchParams }: Pick<PageProps<"/anvandare">, "searchParams">) {
  const { flik } = await searchParams;
  return <UsersContent tab={flik === "inbjudna" ? "inbjudna" : "anvandare"} />;
}

/** Användare. Privat cache: kan förhämtas när man för musen över Användare i menyn. */
async function UsersContent({ tab }: { tab: "anvandare" | "inbjudna" }) {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(() => renderUsers(tab));
}

/** Bara admin: alla användare och väntande inbjudningar i varsin flik. */
async function renderUsers(tab: "anvandare" | "inbjudna") {
  // Användarna hämtas samtidigt som behörigheten; de visas bara för admin (databasen släpper ändå bara ut det man får se)
  const users = getAllUsers();
  users.catch(() => {});
  const [profile, tr] = await Promise.all([getCurrentProfile(), getT()]);
  if (profile?.role !== "admin") return <p className="text-sm text-muted">{tr("Bara admin kan hantera användare.")}</p>;
  const all = await users;
  const invited = all.filter((u) => u.invited && u.active);
  const members = all.filter((u) => !u.invited);

  const tabs = [
    { key: "anvandare", label: tr("Användare"), count: members.filter((u) => u.active).length, href: "/anvandare" },
    { key: "inbjudna", label: tr("Inbjudna"), count: invited.length, href: "/anvandare?flik=inbjudna" },
  ];

  return (
    <div>
      <nav aria-label={tr("Användare")} className="mb-6 flex gap-6 border-b border-line">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === tab ? "page" : undefined}
            className={`-mb-px rounded-none flex items-center gap-1.5 border-b-[3px] pb-2.5 text-sm transition-colors ${
              t.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            <LinkSpinner size={14}>
              {t.label}
              <span className="rounded-full bg-subtle px-1.5 text-xs font-normal text-muted">{t.count}</span>
            </LinkSpinner>
          </Link>
        ))}
      </nav>
      {tab === "inbjudna" ? <InvitedList users={invited} /> : <UserList users={members} meId={profile.id} />}
    </div>
  );
}
