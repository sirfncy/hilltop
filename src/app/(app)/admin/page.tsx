import { Suspense } from "react";
import Link from "next/link";
import { Landmark } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ListSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { Card, Unavailable } from "../installningar/Integrations";

export const metadata = { title: "Inställningar · Hilltop" };

export default function Page() {
  return (
    <div className="page">
      <Suspense fallback={<ListSkeleton />}>
        <AdminSettings />
      </Suspense>
    </div>
  );
}

/** Systeminställningar – bara admin. */
async function AdminSettings() {
  const [profile, locale] = await Promise.all([getCurrentProfile(), getLocale()]);
  const title = t(locale, "Inställningar");
  if (profile?.role !== "admin") {
    return (
      <>
        <PageHeader title={title} />
        <p className="text-sm text-muted">{t(locale, "Bara admin kan se inställningarna.")}</p>
      </>
    );
  }

  return (
    <>
      <PageHeader title={title} />
      <nav aria-label={title} className="mb-10 flex gap-6 overflow-x-auto border-b border-line">
        <Link
          href="/admin"
          aria-current="page"
          className="-mb-px shrink-0 whitespace-nowrap border-b-2 border-primary pb-3 text-sm font-medium text-ink"
        >
          {t(locale, "Integrationer")}
        </Link>
      </nav>
      <div className="space-y-4">
        <Card icon={<Landmark size={18} />} name="Fortnox" action={<Unavailable title={t(locale, "Kommer snart – kopplingen är inte byggd än")} label={t(locale, "Koppla")} />} />
      </div>
    </>
  );
}
