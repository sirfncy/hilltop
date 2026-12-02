import { Suspense } from "react";
import { connection } from "next/server";
import { getAllocationView } from "@/lib/data/allocation";
import { AllocationGrid } from "./AllocationGrid";

export const metadata = { title: "Allokering · Hilltop" };

export default function Page() {
  return (
    <Suspense fallback={<div className="px-10 py-10 text-muted">Laddar allokering…</div>}>
      <Allocation />
    </Suspense>
  );
}

async function Allocation() {
  await connection(); // "denna vecka" räknas vid varje besök
  const view = await getAllocationView(new Date());
  return <AllocationGrid view={view} />;
}
