"use client";

import { ErrorState } from "@/components/ErrorState";

/** Visas i stället för sidan när något går fel – sidomenyn finns kvar. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorState error={error} retry={retry} />;
}
