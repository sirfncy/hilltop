import { Suspense } from "react";
import { GridSkeleton } from "@/components/Skeletons";
import { connection } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { getAllocationView } from "@/lib/data/allocation";
import { AllocationGrid } from "./AllocationGrid";

export const metadata = { title: "Allokering · Hilltop" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page"><GridSkeleton /></div>}>
      <Allocation />
    </Suspense>
  );
}

async function Allocation() {
  await connection(); // "denna vecka" räknas vid varje besök
  const profile = await getCurrentProfile();
  const isAdmin = profile?.role === "admin";
  // Admin ser allas allokering, andra bara sin egen
  const view = await getAllocationView(new Date(), isAdmin ? null : (profile?.id ?? "00000000-0000-0000-0000-000000000000"));
  return <AllocationGrid view={view} isAdmin={isAdmin} />;
}
