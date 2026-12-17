"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  size = "md",
}: {
  projects: ProjectWithTasks[];
  projectId: string;
  subprojectId: string;
  onChange: (projectId: string, subprojectId: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  /** sm = 32 px hög, för täta rader */
  size?: "md" | "sm";
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const ownInput = useRef<HTMLInputElement>(null);
  const field = inputRef ?? ownInput;
  const list = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  // Markerat val när man går i listan med piltangenterna
  const [active, setActive] = useState(-1);

  // Listan ritas ovanpå sidan (portal), så att den aldrig klipps av en ruta eller rad.
  // Den läggs under fältet – eller ovanför om det inte får plats – och hålls inom fönstret.
  function place(el: HTMLElement) {
    const r = el.getBoundingClientRect();
    const width = Math.max(r.width, Math.min(260, window.innerWidth - 16));
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 200 && above > below;
    setPos(
      up
        ? { left, width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(256, above) }
        : { left, width, top: r.bottom + 4, maxHeight: Math.min(256, below) },
    );
  }

  // Rullar sidan följer inte listan med – stäng den hellre (men inte när man rullar i själva listan)
  useEffect(() => {
    if (!open) return;
    const scroll = (e: Event) => !list.current?.contains(e.target as Node) && field.current?.blur();
    const resize = () => field.current?.blur();
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [open, field]);

  const selectedProject = projects.find((p) => p.id === projectId);
  const selectedSub = selectedProject?.subprojects.find((s) => s.id === subprojectId);
  const selectedText = selectedProject
    ? `${selectedProject.code ? `${selectedProject.code} · ` : ""}${selectedProject.name}${selectedSub ? ` · ${selectedSub.name}` : ""}`
    : "";

  const q = query.trim().toLowerCase();
  const filtered = !q
    ? projects
    : projects.filter((p) => `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q) || p.subprojects.some((s) => s.name.toLowerCase().includes(q)));

  // Raderna i listan i den ordning de syns – för piltangenterna
  const showSubs = (p: ProjectWithTasks) =>
    p.subprojects.length >= 2 && (expanded === p.id || (!!q && p.subprojects.some((s) => s.name.toLowerCase().includes(q))))
      ? p.subprojects.filter((s) => !q || s.name.toLowerCase().includes(q) || `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q))
      : [];
  const rows = filtered.flatMap((p) => [{ id: p.id, run: () => clickProject(p) }, ...showSubs(p).map((s) => ({ id: `${p.id}:${s.id}`, run: () => pick(p, s.id) }))]);
  const optionId = (key: string) => `${listId}-${key}`;
  const activeKey = rows[active]?.id;

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        place(e.currentTarget);
        setOpen(true);
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (rows.length === 0 ? -1 : (a + step + rows.length) % rows.length));
    } else if (e.key === "Enter" && open && rows[active]) {
      e.preventDefault();
      rows[active].run();
    } else if (e.key === "Escape" && open) {
      // Stänger bara listan – inte panelen fältet ligger i
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
      setQuery("");
      setActive(-1);
    }
  }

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
        ref={field}
        role="combobox"
        aria-label={tr("Kund")}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && activeKey ? optionId(activeKey) : undefined}
        onKeyDown={onKeyDown}
        value={open ? query : selectedText}
        placeholder={open ? selectedText || tr("Välj kund…") : tr("Välj kund…")}
        onFocus={(e) => {
          place(e.currentTarget);
          setOpen(true);
          // Har kunden flera projekt visas de direkt
          if ((selectedProject?.subprojects.length ?? 0) >= 2) setExpanded(selectedProject!.id);
          else if (projects.length === 1 && projects[0].subprojects.length >= 2) setExpanded(projects[0].id);
        }}
        onBlur={() => {
          setOpen(false);
          setQuery("");
          setActive(-1);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(-1);
          if (!open) place(e.currentTarget);
          setOpen(true);
        }}
        className={`w-full truncate border border-line bg-surface pl-9 pr-3 outline-none placeholder:text-muted focus:border-primary ${size === "sm" ? "h-8 rounded-md text-sm" : "h-[38px] rounded-lg"}`}
      />

      {open &&
        pos &&
        createPortal(
        <ul ref={list} id={listId} role="listbox" style={pos} className="fixed z-[60] overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
          {filtered.length === 0 && <li className="px-3 py-2 text-sm text-muted">{tr("Inga träffar")}</li>}
          {filtered.map((p) => {
            const isExpanded = expanded === p.id || (!!q && p.subprojects.some((s) => s.name.toLowerCase().includes(q)));
            return (
              <li key={p.id} role="presentation">
                <button
                  type="button"
                  id={optionId(p.id)}
                  role="option"
                  aria-selected={activeKey === p.id}
                  tabIndex={-1}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    clickProject(p);
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-subtle ${activeKey === p.id ? "bg-subtle" : ""}`}
                >
                  {p.code && <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{p.code}</span>}
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.subprojects.length >= 2 && (
                    <ChevronRight size={14} className={`shrink-0 text-muted transition-transform ${isExpanded ? "rotate-90" : ""}`} />
                  )}
                  {p.id === projectId && p.subprojects.length <= 1 && <Check size={14} className="shrink-0 text-primary" />}
                </button>
                {isExpanded && p.subprojects.length >= 2 && (
                  <ul role="group" className="ml-4 border-l border-line pl-2">
                    {p.subprojects
                      .filter((s) => !q || s.name.toLowerCase().includes(q) || `${p.name} ${p.code ?? ""}`.toLowerCase().includes(q))
                      .map((s) => (
                        <li key={s.id} role="presentation">
                          <button
                            type="button"
                            id={optionId(`${p.id}:${s.id}`)}
                            role="option"
                            aria-selected={activeKey === `${p.id}:${s.id}`}
                            tabIndex={-1}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              pick(p, s.id);
                            }}
                            className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-subtle ${activeKey === `${p.id}:${s.id}` ? "bg-subtle" : ""}`}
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
        </ul>,
          document.body,
        )}
    </div>
  );
}
