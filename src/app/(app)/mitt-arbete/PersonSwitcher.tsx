"use client";

import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { FilterMenu } from "@/components/FilterMenu";
import type { Person } from "@/lib/types";
import { useT } from "@/components/LocaleProvider";

/**
 * Byter vems arbete som visas. Tomt värde = den egna vyn, "none" = ärenden som ingen är tilldelad.
 * `people` är tom för den som inte är projektledare/admin – då finns bara de två första valen.
 */
export function PersonSwitcher({ people, value }: { people: Person[]; value: string }) {
  const tr = useT();
  const router = useRouter();
  return (
    <FilterMenu
      label={tr("Visa för")}
      icon={<Users size={14} className="shrink-0" />}
      allLabel={tr("Mig själv")}
      searchPlaceholder={tr("Sök person…")}
      neutral
      value={value}
      options={[
        { value: "none", label: tr("Ingen tilldelad") },
        ...people.map((p) => ({ value: p.id, label: p.full_name ?? p.email ?? tr("Namnlös") })),
      ]}
      onChange={(id) => router.push(id ? `/mitt-arbete?person=${id}` : "/mitt-arbete")}
    />
  );
}
