"use client";

import { useId, useState } from "react";
import { Check, ChevronRight, Search } from "lucide-react";
import type { ProjectWithTasks } from "@/lib/data/time";
import { useT } from "@/components/LocaleProvider";

/**
 * Kunddropdown. Har kunden minst två projekt vecklas de ut direkt i samma lista i stället för
 * att behöva väljas i ett separat steg – har den högst ett väljs det automatiskt.
 */
export function CustomerSelect({
  projects,
  projectId,
  subprojectId,
  onChange,
  inputRef,
}: {
  projects: ProjectWithTasks[];
  projectId: string;
  subprojectId: string;
  onChange: (projectId: string, subprojectId: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const selectedProject = projects.find((p) => p.id === projectId);
  const selectedSub = selectedProject?.subprojects.find((s) => s.id === subprojectId);
  const selectedText = selectedProject
    ? `${selectedProject.code ? `${selectedProject.code} · ` : ""}${selectedProject.name}${selectedSub ? ` · ${selectedSub.name}` : ""}`
    : "";

  const q = query.trim().toLowerCase();
  const filtered = !q
    ? projects
    : projects.filter((p) => `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q) || p.subprojects.some((s) => s.name.toLowerCase().includes(q)));

  function pick(p: ProjectWithTasks, subId: string) {
    onChange(p.id, subId);
    setOpen(false);
    setQuery("");
    setExpanded(null);
  }

  function clickProject(p: ProjectWithTasks) {
    if (p.subprojects.length >= 2 && !q) {
      setExpanded((e) => (e === p.id ? null : p.id));
      return;
    }
    pick(p, p.subprojects[0]?.id ?? "");
  }

  return (
    <div className="relative">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input
        ref={inputRef}
        role="combobox"
        aria-label={tr("Kund")}
        aria-expanded={open}
        aria-controls={listId}
        value={open ? query : selectedText}
        placeholder={open ? selectedText || tr("Välj kund…") : tr("Välj kund…")}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setQuery("");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        className="w-full truncate rounded-lg border border-line bg-surface py-2 pl-9 pr-3 outline-none placeholder:text-muted focus:border-primary"
      />

      {open && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
          {filtered.length === 0 && <li className="px-3 py-2 text-sm text-muted">{tr("Inga träffar")}</li>}
          {filtered.map((p) => {
            const isExpanded = expanded === p.id || (!!q && p.subprojects.some((s) => s.name.toLowerCase().includes(q)));
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    clickProject(p);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-subtle"
                >
                  {p.code && <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{p.code}</span>}
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.subprojects.length >= 2 && (
                    <ChevronRight size={14} className={`shrink-0 text-muted transition-transform ${isExpanded ? "rotate-90" : ""}`} />
                  )}
                  {p.id === projectId && p.subprojects.length <= 1 && <Check size={14} className="shrink-0 text-primary" />}
                </button>
                {isExpanded && p.subprojects.length >= 2 && (
                  <ul className="ml-4 border-l border-line pl-2">
                    {p.subprojects
                      .filter((s) => !q || s.name.toLowerCase().includes(q) || `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q))
                      .map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              pick(p, s.id);
                            }}
                            className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-subtle"
                          >
                            <span className="min-w-0 flex-1 truncate">{s.name}</span>
                            {p.id === projectId && s.id === subprojectId && <Check size={14} className="shrink-0 text-primary" />}
                          </button>
                        </li>
                      ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
