import { Suspense } from "react";
import { connection } from "next/server";
import { ListSkeleton } from "@/components/Skeletons";
import { getInbox } from "@/lib/data/inbox";
import { InboxFeed } from "./InboxFeed";
import { getLocale } from "@/lib/locale";

export const metadata = { title: "Inbox · Hilltop" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page"><ListSkeleton rows={6} /></div>}>
      <Inbox />
    </Suspense>
  );
}

async function Inbox() {
  await connection();
  const [data, locale] = await Promise.all([getInbox(), getLocale()]);
  return <InboxFeed data={data} locale={locale} />;
}
