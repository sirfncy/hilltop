"use client";

import { useT } from "@/components/LocaleProvider";
import { useState, useTransition } from "react";
import { UserPlus, X } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { SearchSelect } from "@/components/SearchSelect";
import { addProjectMember, removeProjectMember } from "@/lib/actions/projectExtras";
import type { Person } from "@/lib/types";
import { Notice } from "@/components/Notice";
import { safeAction } from "@/lib/safeAction";

/** Vilka som är med i projektet. Bara medlemmar (och admin) ser projektet. */
export function ProjectMembers({ projectId, members, others, meId, canManage = true }: { projectId: string; members: Person[]; others: Person[]; meId: string | null; /** Kunder kan inte ändra medlemmar */ canManage?: boolean }) {
  const tr = useT();
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const res = await safeAction(action());
      setError(res.error ?? null);
    });

  return (
    <section className="space-y-4">
      {error && (
        <Notice tone="error">{error}</Notice>
      )}
      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {members.length === 0 && <li className="px-5 py-3 text-sm text-muted">{tr("Inga medlemmar.")}</li>}
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-5 py-2.5">
            <Avatar name={m.full_name ?? m.email} src={m.avatar_url} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                {m.full_name ?? m.email}
                {m.id === meId && <span className="text-muted"> ({tr("du")})</span>}
              </span>
              {m.full_name && <span className="block truncate text-xs text-muted">{m.email}</span>}
            </span>
            <span className="shrink-0 rounded-full bg-subtle px-2 py-0.5 text-xs text-muted">{m.user_type === "kund" ? tr("Kund") : tr("Anställd")}</span>
            {canManage && m.user_type !== "kund" && <button
              type="button"
              aria-label={tr("Ta bort {name} från projektet", { name: m.full_name ?? m.email ?? "" })}
              onClick={() => run(() => removeProjectMember(projectId, m.id))}
              className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-alert"
            >
              <X size={15} />
            </button>}
          </li>
        ))}
      </ul>

      {canManage && others.length > 0 ? (
        <form
          className="flex items-end gap-2"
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
              placeholder={tr("Sök person att bjuda in…")}
              label={tr("Person att bjuda in")}
            />
          </div>
          <button
            type="submit"
            disabled={!pick || pending}
            className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            <UserPlus size={15} />
            {tr("Bjud in")}
          </button>
        </form>
      ) : null}
    </section>
  );
}
