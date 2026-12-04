"use client";

import { useState, useTransition } from "react";
import { UserPlus, X } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { SearchSelect } from "@/components/SearchSelect";
import { addProjectMember, removeProjectMember } from "@/lib/actions/projectExtras";
import type { Person } from "@/lib/types";

/** Vilka som är med i projektet. Bara medlemmar (och admin) ser projektet. */
export function ProjectMembers({ projectId, members, others, meId }: { projectId: string; members: Person[]; others: Person[]; meId: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });

  return (
    <section className="space-y-4">
      <p className="text-sm text-muted">Bara medlemmar ser projektet, dess bräde och ärenden. Du kan bjuda in personer som redan har ett konto i Hilltop.</p>
      {error && (
        <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">
          {error}
        </p>
      )}
      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {members.length === 0 && <li className="px-5 py-3 text-sm text-muted">Inga medlemmar.</li>}
        {members.map((m) => (
          <li key={m.id} className="group flex items-center gap-3 px-5 py-2.5">
            <Avatar name={m.full_name ?? m.email} src={m.avatar_url} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                {m.full_name ?? m.email}
                {m.id === meId && <span className="text-muted"> (du)</span>}
              </span>
              {m.full_name && <span className="block truncate text-xs text-muted">{m.email}</span>}
            </span>
            <button
              type="button"
              aria-label={`Ta bort ${m.full_name ?? m.email} från projektet`}
              onClick={() => run(() => removeProjectMember(projectId, m.id))}
              className="rounded-md p-1.5 text-muted opacity-0 hover:bg-subtle hover:text-alert focus:opacity-100 group-hover:opacity-100"
            >
              <X size={15} />
            </button>
          </li>
        ))}
      </ul>

      {others.length > 0 ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pick) return;
            const id = pick;
            setPick("");
            run(() => addProjectMember(projectId, id));
          }}
        >
          <div className="flex-1">
            <SearchSelect
              options={others.map((p) => ({ value: p.id, label: p.full_name ?? p.email ?? "", hint: p.full_name ? (p.email ?? undefined) : undefined }))}
              value={pick}
              onChange={setPick}
              placeholder="Sök person att bjuda in…"
              label="Person att bjuda in"
            />
          </div>
          <button
            type="submit"
            disabled={!pick || pending}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            <UserPlus size={15} />
            Bjud in
          </button>
        </form>
      ) : (
        <p className="text-xs text-muted">Alla användare är redan med. Nya användare bjuds in av admin under Inställningar → Admin.</p>
      )}
    </section>
  );
}
