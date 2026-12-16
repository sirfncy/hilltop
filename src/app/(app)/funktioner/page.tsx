import { Suspense } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { FeaturesSkeleton } from "@/components/Skeletons";
import { PageHeader } from "@/components/PageHeader";
import { Notice } from "@/components/Notice";
import { getCurrentProfile } from "@/lib/auth";
import { getT } from "@/lib/locale";
import { getAppSettingsRow } from "@/lib/settings";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { anthropicConfigured } from "@/lib/ai/claude";
import { CLAUDE_FEATURES, featureOn } from "@/lib/claudeFeatures";
import { FeatureList } from "./FeatureList";

export const metadata = { title: "Funktioner · Hilltop" };

export default function Page() {
  return (
    <div className="page">
      <Suspense fallback={<FeaturesSkeleton />}>
        <Features />
      </Suspense>
    </div>
  );
}

/** Funktioner. Privat cache: kan förhämtas när man för musen över Funktioner i menyn. */
async function Features() {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(renderFeatures);
}

/** Bara admin: Claude-funktionerna för hela teamet, var och en med ett reglage. */
async function renderFeatures() {
  const [profile, tr, settings] = await Promise.all([getCurrentProfile(), getT(), getAppSettingsRow()]);
  const header = <PageHeader title={tr("Funktioner")} />;
  if (profile?.role !== "admin")
    return (
      <>
        {header}
        <p className="text-sm text-muted">{tr("Bara admin kan ändra funktionerna.")}</p>
      </>
    );
  const features = CLAUDE_FEATURES.map((f) => ({ key: f.key, name: f.name, description: f.description, on: featureOn(settings?.claude_features, f.key) }));
  return (
    <>
      {header}
      <div className="max-w-2xl space-y-6">
        {isSupabaseConfigured && !anthropicConfigured() && (
          <Notice tone="warning">{tr("Claude är inte uppsatt än (ANTHROPIC_API_KEY saknas). Funktionerna gör inget förrän nyckeln finns.")}</Notice>
        )}
        <FeatureList features={features} />
      </div>
    </>
  );
}
