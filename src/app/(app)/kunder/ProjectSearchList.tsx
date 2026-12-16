"use client";

import { LinkSpinner } from "@/components/Spinner";
import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Pause, Search } from "lucide-react";
import { ProjectIcon } from "@/components/ProjectIcon";
import { useT } from "@/components/LocaleProvider";
import { Segmented } from "@/components/Segmented";
import type { ProjectSummary } from "@/lib/types";

/** Projektlistan med sökfält – filtrerar på namn och nyckel medan du skriver. */
export function ProjectSearchList({ projects, showIcons = true }: { projects: ProjectSummary[]; /** Kunder ser inga projektikoner */ showIcons?: boolean }) {
  const tr = useT();
  const [query, setQuery] = useState("");
  // Aktiva visas från början; pausade kunder har en egen flik
  const [show, setShow] = useState<"active" | "paused">("active");
  const q = query.trim().toLowerCase();
  const paused = (p: ProjectSummary) => p.status === "pausat";
  const inTab = projects.filter((p) => (show === "paused" ? paused(p) : !paused(p)));
  const shown = q ? inTab.filter((p) => `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q)) : inTab;

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
      <label className="relative block min-w-0 flex-1">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
          placeholder={tr("Sök kund…")}
          aria-label={tr("Sök kund på namn eller nyckel")}
          className="h-[38px] w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </label>
      <Segmented
        label={tr("Visa kunder")}
        value={show}
        onChange={setShow}
        options={[
          { value: "active", label: tr("Aktiva"), count: projects.filter((p) => !paused(p)).length },
          { value: "paused", label: tr("Pausade"), count: projects.filter(paused).length },
        ]}
      />
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {shown.length === 0 && (
          <li className="px-5 py-4 text-sm text-muted">
            {q ? tr("Inga projekt matchar ”{query}”.", { query }) : show === "paused" ? tr("Inga pausade kunder.") : tr("Inga aktiva kunder.")}
          </li>
        )}
        {shown.map((p) => {
          const isPaused = paused(p);
          return (
          <li key={p.id}>
            <Link href={`/kunder/${p.id}`} className={`flex items-center gap-4 px-5 py-4 transition-colors hover:bg-subtle ${isPaused ? "bg-subtle/60" : ""}`}>
              {showIcons && <ProjectIcon name={p.name} src={p.icon_url} />}
              <span className="w-16 shrink-0 text-xs font-medium tracking-wide text-muted">{p.code ?? "–"}</span>
              <span className={`min-w-0 flex-1 truncate font-medium ${isPaused ? "text-muted" : ""}`}>{p.name}</span>
              {isPaused && <PausedBadge />}
              <LinkSpinner><ChevronRight size={16} className="text-line-strong" /></LinkSpinner>
            </Link>
          </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Tydlig markering att ett projekt är pausat (det syns då bara här). */
export function PausedBadge() {
  const tr = useT();
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sun-700/30 bg-sun-100 px-2 py-0.5 text-[11px] font-medium text-sun-900">
      <Pause size={10} aria-hidden />
      {tr("Pausat")}
    </span>
  );
}
