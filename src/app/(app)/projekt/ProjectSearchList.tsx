"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import type { ProjectSummary } from "@/lib/types";

/** Projektlistan med sökfält – filtrerar på namn och nyckel medan du skriver. */
export function ProjectSearchList({ projects }: { projects: ProjectSummary[] }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? projects.filter((p) => `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q)) : projects;

  return (
    <div className="max-w-6xl">
      <label className="relative mb-4 block">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
          placeholder="Sök projekt…"
          aria-label="Sök projekt på namn"
          className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </label>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {shown.length === 0 && <li className="px-5 py-4 text-sm text-muted">Inga projekt matchar ”{query}”.</li>}
        {shown.map((p) => (
          <li key={p.id}>
            <Link href={`/projekt/${p.id}`} className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-subtle">
              <span className="w-16 shrink-0 text-xs font-medium tracking-wide text-muted">{p.code ?? "–"}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
              <span className="shrink-0 text-xs text-muted">{p.open_count} öppna</span>
              <ChevronRight size={16} className="text-line-strong" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
