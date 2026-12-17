"use client";

import { GitBranch, GitCommitHorizontal, GitPullRequest } from "lucide-react";
import { useT } from "./LocaleProvider";
import { CODE_STATUS_LABEL, CODE_STATUS_TONE, codeStatus, gitLinkLabel, type GitLink } from "@/lib/gitStatus";

type ReleaseOption = { id: string; name: string; status: "unreleased" | "released" | "archived" };

/** Välj vilken release ärendet ingår i (som "Fix version" i Jira). */
export function ReleaseSelect({ id, releases, value, onChange }: { id: string; releases: ReleaseOption[]; value: string | null; onChange: (id: string | null) => void }) {
  const tr = useT();
  // Släppta och arkiverade visas bara om ärendet redan ligger där
  const options = releases.filter((r) => r.status === "unreleased" || r.id === value);
  return (
    <select
      id={id}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      className={`h-9 max-w-full rounded-md border border-transparent bg-transparent px-1.5 text-sm outline-none hover:border-line focus:border-primary ${value ? "" : "text-muted"}`}
    >
      <option value="">{tr("Ingen release")}</option>
      {options.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
          {r.status === "released" ? ` (${tr("Släppt").toLowerCase()})` : ""}
        </option>
      ))}
    </select>
  );
}

const ICON = { branch: GitBranch, pull_request: GitPullRequest, commit: GitCommitHorizontal } as const;

/** Var ändringen ligger enligt GitHub, och länkar till branch, pull requests och commits. */
export function CodeSection({ links }: { links: GitLink[] }) {
  const tr = useT();
  const status = codeStatus(links);
  // Pull requests först, sedan brancher, sist commits – högst fem
  const order = { pull_request: 0, branch: 1, commit: 2 } as const;
  const shown = [...links].sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 5);
  return (
    <div className="w-full space-y-1.5">
      {status && <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${CODE_STATUS_TONE[status]}`}>{tr(CODE_STATUS_LABEL[status])}</span>}
      <ul className="space-y-1">
        {shown.map((l) => {
          const Icon = ICON[l.kind];
          return (
            <li key={l.id} className="flex min-w-0 items-center gap-1.5 text-xs">
              <Icon size={13} className="shrink-0 text-muted" aria-hidden />
              <a href={l.url ?? undefined} target="_blank" rel="noreferrer" className="shrink-0 font-medium text-ink-2 hover:text-primary hover:underline">
                {gitLinkLabel(l)}
              </a>
              {l.title && <span className="min-w-0 truncate text-muted">{l.title}</span>}
              {l.kind === "pull_request" && l.state && l.state !== "open" && (
                <span className="shrink-0 text-muted">· {l.state === "merged" ? tr("mergad") : tr("stängd")}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
