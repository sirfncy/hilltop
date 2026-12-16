import { Suspense } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { InboxSkeleton } from "@/components/Skeletons";
import { getInbox, getInboxGoogle } from "@/lib/data/inbox";
import { InboxFeed } from "./InboxFeed";
import { InboxGoogleProvider, ProvideInboxGoogle } from "./InboxGoogle";
import { getLocale } from "@/lib/locale";
import { claudeEnabled } from "@/lib/ai/claude";

export const metadata = { title: "Inbox · Hilltop" };

export default function Page() {
  return (
    <InboxGoogleProvider>
      <Suspense fallback={<div className="page"><InboxSkeleton /></div>}>
        <Inbox />
      </Suspense>
      {/* Google (mejl och inbjudningar) väntas inte in – det fylls på i flödet när det kommer */}
      <Suspense fallback={null}>
        <Google />
      </Suspense>
    </InboxGoogleProvider>
  );
}

/** Inbox. Privat cache: kan förhämtas när man för musen över Inbox i menyn. */
async function Inbox() {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(async () => {
    const [data, locale, claude] = await Promise.all([getInbox(), getLocale(), claudeEnabled("mailTask")]);
    return <InboxFeed data={data} locale={locale} claude={claude} />;
  });
}

/** Hämtas vid varje besök (inte cachat), eftersom svaren från Google ändras hela tiden. */
async function Google() {
  return <ProvideInboxGoogle google={await getInboxGoogle()} />;
}
