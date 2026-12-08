"use client";

import { LinkSpinner } from "@/components/Spinner";
import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Pause, Search } from "lucide-react";
import { AvatarStack } from "@/components/AssigneeMenu";
import { ProjectIcon } from "@/components/ProjectIcon";
import { useT } from "@/components/LocaleProvider";
import type { ProjectSummary } from "@/lib/types";

/** Projektlistan med sökfält – filtrerar på namn och nyckel medan du skriver. */
export function ProjectSearchList({ projects, showIcons = true }: { projects: ProjectSummary[]; /** Kunder ser inga projektikoner */ showIcons?: boolean }) {
  const tr = useT();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const matches = q ? projects.filter((p) => `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q)) : projects;
  // Pausade projekt sist
  const shown = [...matches].sort((a, b) => Number(a.status === "pausat") - Number(b.status === "pausat"));

  return (
    <div>
      <label className="relative mb-4 block">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
          placeholder={tr("Sök projekt…")}
          aria-label={tr("Sök projekt på namn")}
          className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </label>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {shown.length === 0 && <li className="px-5 py-4 text-sm text-muted">{tr("Inga projekt matchar ”{query}”.", { query })}</li>}
        {shown.map((p) => {
          const paused = p.status === "pausat";
          return (
          <li key={p.id}>
            <Link href={`/projekt/${p.id}`} className={`flex items-center gap-4 px-5 py-4 transition-colors hover:bg-subtle ${paused ? "bg-subtle/60" : ""}`}>
              {showIcons && <ProjectIcon name={p.name} src={p.icon_url} />}
              <span className="w-16 shrink-0 text-xs font-medium tracking-wide text-muted">{p.code ?? "–"}</span>
              <span className={`min-w-0 flex-1 truncate font-medium ${paused ? "text-muted" : ""}`}>{p.name}</span>
              {paused && <PausedBadge />}
              {p.members && p.members.length > 0 && <MemberAvatars members={p.members} />}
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

const MAX_AVATARS = 5;

/** Projektets medlemmar som överlappande avatarer (högst fem, sedan +N). */
function MemberAvatars({ members }: { members: NonNullable<ProjectSummary["members"]> }) {
  const shown = members.slice(0, MAX_AVATARS);
  const more = members.length - shown.length;
  return (
    <span className="flex shrink-0 items-center gap-1.5" title={members.map((m) => m.name).filter(Boolean).join(", ")}>
      <AvatarStack people={shown.map((m) => ({ name: m.name, src: m.avatar_url }))} size="md" />
      {more > 0 && <span className="text-xs text-muted">+{more}</span>}
    </span>
  );
}
