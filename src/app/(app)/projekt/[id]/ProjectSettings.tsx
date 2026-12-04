"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { FolderOpen, Plus, Settings, Trash2, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import type { Person, Project, Subproject } from "@/lib/types";
import {
  createSubproject,
  deleteSubproject,
  setProjectDriveFolder,
  updateProjectSettings,
  updateSubproject,
} from "../actions";

type Run = (action: () => Promise<{ error?: string }>) => void;

/** Kugghjul (bara för admin) som öppnar projektets inställningar i en sidopanel. */
export function ProjectSettingsButton({ project, people, subprojects }: { project: Project; people: Person[]; subprojects: Subproject[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Projektinställningar"
        title="Projektinställningar"
        className="grid size-8 shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2 transition-colors hover:bg-subtle hover:text-ink"
      >
        <Settings size={16} />
      </button>
      {open && <SettingsPanel project={project} people={people} subprojects={subprojects} onClose={() => setOpen(false)} />}
    </>
  );
}

function SettingsPanel({
  project,
  people,
  subprojects,
  onClose,
}: {
  project: Project;
  people: Person[];
  subprojects: Subproject[];
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    panel.current?.focus();
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const run: Run = (action) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });

  const personOptions = people.map((p) => ({ value: p.id, label: p.full_name ?? p.email ?? "Okänd" }));

  return (
    <>
      <div className="fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Projektinställningar"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[460px] flex-col border-l border-line bg-surface shadow-2xl outline-none"
      >
        <header className="flex items-center gap-2 border-b border-line px-6 py-3">
          <Settings size={16} className="text-muted" />
          <h2 className="font-medium">Inställningar</h2>
          <span className="truncate text-xs text-muted">{project.name}</span>
          <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>

        <div className={`flex-1 space-y-8 overflow-y-auto px-6 py-6 ${pending ? "opacity-70" : ""}`}>
          {error && (
            <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">
              {error}
            </p>
          )}

          <Field label="Status" hint={project.status === "pausat" ? "Pausade projekt syns bara under Projekt." : undefined}>
            <Segmented
              label="Status"
              value={project.status === "pausat" ? "pausat" : "aktivt"}
              options={[
                ["aktivt", "Aktivt"],
                ["pausat", "Pausat"],
              ]}
              onChange={(status) => run(() => updateProjectSettings(project.id, { status }))}
            />
          </Field>

          <Field label="Arbetssätt" hint={project.work_mode === "continuous" ? "Inga sprintar – allt som inte är klart ligger på brädet." : "Ärenden planeras i sprintar."}>
            <Segmented
              label="Arbetssätt"
              value={project.work_mode}
              options={[
                ["sprint", "Sprintar"],
                ["continuous", "Löpande"],
              ]}
              onChange={(work_mode) => run(() => updateProjectSettings(project.id, { work_mode }))}
            />
          </Field>

          <label className="flex cursor-pointer items-center justify-between gap-4">
            <span>
              <span className="block text-sm font-medium">Debiterbar kund</span>
              <span className="block text-xs text-muted">
                {project.billable ? "Tid kan faktureras kunden." : "Tid faktureras aldrig – valet syns inte vid tidrapportering."}
              </span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={project.billable}
              onChange={(e) => {
                const billable = e.target.checked;
                run(() => updateProjectSettings(project.id, { billable }));
              }}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
            />
          </label>

          <Field label="Projektägare">
            <SearchSelect
              label="Projektägare"
              placeholder="Välj person…"
              emptyLabel="Ingen projektägare"
              options={personOptions}
              value={project.owner_id ?? ""}
              onChange={(id) => run(() => updateProjectSettings(project.id, { owner_id: id || null }))}
            />
          </Field>

          <Field label="Projektledare">
            <SearchSelect
              label="Projektledare"
              placeholder="Välj person…"
              emptyLabel="Ingen projektledare"
              options={personOptions}
              value={project.project_manager_id ?? ""}
              onChange={(id) => run(() => updateProjectSettings(project.id, { project_manager_id: id || null }))}
            />
          </Field>

          <DriveFolder key={project.drive_folder_id ?? "none"} project={project} run={run} />

          <Subprojects projectId={project.id} items={subprojects} run={run} />
        </div>
      </aside>
    </>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      {children}
      {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg bg-subtle p-0.5">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          onClick={() => value !== key && onChange(key)}
          className={`rounded-md px-3 py-1 text-sm transition-colors ${
            value === key ? "bg-surface font-medium text-ink shadow-sm" : "text-ink-2 hover:text-ink"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Google Drive-mapp: allt i mappen (och undermappar) visas under Dokument. */
function DriveFolder({ project, run }: { project: Project; run: Run }) {
  const [text, setText] = useState("");
  return (
    <Field label="Google Drive-mapp" hint="Allt i mappen och dess undermappar visas automatiskt under Dokument.">
      {project.drive_folder_id ? (
        <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
          <FolderOpen size={16} className="shrink-0 text-muted" />
          <a
            href={`https://drive.google.com/drive/folders/${project.drive_folder_id}`}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 flex-1 truncate hover:underline"
          >
            {project.drive_folder_name ?? "Google Drive-mapp"}
          </a>
          <button
            type="button"
            onClick={() => run(() => setProjectDriveFolder(project.id, ""))}
            className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-subtle hover:text-alert"
          >
            Koppla bort
          </button>
        </div>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) run(() => setProjectDriveFolder(project.id, text));
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="https://drive.google.com/drive/folders/…"
            aria-label="Länk till Drive-mappen"
            className="min-w-0 flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            Koppla
          </button>
        </form>
      )}
    </Field>
  );
}

/** Subprojekt, t.ex. "Bolån" och "Retainer". Bara för fakturering och tidrapportering. */
function Subprojects({ projectId, items, run }: { projectId: string; items: Subproject[]; run: Run }) {
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <p className="text-sm font-medium">Subprojekt</p>
      <p className="mt-0.5 text-xs text-muted">För fakturering och tidrapportering. Finns det subprojekt väljer man ett när man registrerar tid.</p>
      {items.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {items.map((sp) => (
            <li key={sp.id} className="group flex items-center gap-2 px-3 py-1.5 text-sm">
              <input
                defaultValue={sp.name}
                aria-label={`Namn på ${sp.name}`}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next && next !== sp.name) run(() => updateSubproject(projectId, sp.id, { name: next }));
                  else e.target.value = sp.name;
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className={`min-w-0 flex-1 rounded px-1 py-0.5 outline-none hover:bg-subtle focus:bg-subtle ${sp.active ? "" : "text-muted line-through"}`}
              />
              <button
                type="button"
                onClick={() => run(() => updateSubproject(projectId, sp.id, { active: !sp.active }))}
                className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-subtle hover:text-ink"
              >
                {sp.active ? "Avsluta" : "Återaktivera"}
              </button>
              <button
                type="button"
                aria-label={`Ta bort ${sp.name}`}
                onClick={() => run(() => deleteSubproject(projectId, sp.id))}
                className="rounded p-1 text-muted opacity-0 hover:text-alert focus:opacity-100 group-hover:opacity-100"
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return setAdding(false);
            run(() => createSubproject(projectId, name));
            setName("");
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setAdding(false);
              }
            }}
            placeholder="Namn, t.ex. Retainer"
            aria-label="Namn på nytt subprojekt"
            className="min-w-0 flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
          />
          <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover">
            Lägg till
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
        >
          <Plus size={13} />
          Lägg till subprojekt
        </button>
      )}
    </div>
  );
}
