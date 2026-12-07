"use client";

import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { FilterMenu } from "@/components/FilterMenu";
import type { Person } from "@/lib/types";

/** Låter en projektledare byta till någon annans "Mitt arbete". Tomt värde = den egna vyn. */
export function PersonSwitcher({ people, value }: { people: Person[]; value: string }) {
  const router = useRouter();
  return (
    <FilterMenu
      label="Visa för"
      icon={<Users size={14} className="shrink-0" />}
      allLabel="Mig själv"
      searchPlaceholder="Sök person…"
      value={value}
      options={people.map((p) => ({ value: p.id, label: p.full_name ?? p.email ?? "Namnlös" }))}
      onChange={(id) => router.push(id ? `/veckoplan?vy=lista&person=${id}` : "/veckoplan?vy=lista")}
    />
  );
}
