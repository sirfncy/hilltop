import { Suspense } from "react";
import { connection } from "next/server";
import { InboxSkeleton } from "@/components/Skeletons";
import { getInbox, getInboxGoogle } from "@/lib/data/inbox";
import { InboxFeed } from "./InboxFeed";
import { getLocale } from "@/lib/locale";

export const metadata = { title: "Inbox · Hilltop" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page"><InboxSkeleton /></div>}>
      <Inbox />
    </Suspense>
  );
}

async function Inbox() {
  await connection();
  // Google (mejl och inbjudningar) väntas inte in – det fylls på i flödet när det kommer
  const google = getInboxGoogle();
  const [data, locale] = await Promise.all([getInbox(), getLocale()]);
  return <InboxFeed data={data} google={google} locale={locale} />;
}
