import { Suspense } from "react";
import { connection } from "next/server";
import { ListSkeleton } from "@/components/Skeletons";
import { getInbox } from "@/lib/data/inbox";
import { InboxFeed } from "./InboxFeed";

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
  const data = await getInbox();
  return <InboxFeed data={data} />;
}
