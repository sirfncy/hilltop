"use client";

import { useT } from "@/components/LocaleProvider";
import { Segmented } from "@/components/Segmented";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useState, useTransition } from "react";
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
import { Notice } from "@/components/Notice";

type Run = (action: () => Promise<{ error?: string }>) => void;

/** Kugghjul (bara för admin) som öppnar projektets inställningar i en sidopanel. */
export function ProjectSettingsButton({ project, people, subprojects }: { project: Project; people: Person[]; subprojects: Subproject[] }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tr("Projektinställningar")}
        title={tr("Projektinställningar")}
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
  onClose: onCloseProp,
}: {
  project: Project;
  people: Person[];
  subprojects: Subproject[];
  onClose: () => void;
}) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run: Run = (action) =>
    startTransition(async () => {
      const res = await action();
      setError(res.error ?? null);
    });

  const personOptions = people.map((p) => ({ value: p.id, label: p.full_name ?? p.email ?? tr("Okänd") }));

  return (
    <Slideover onClose={onClose} closing={closing} label={tr("Projektinställningar")} width={460}>
    <header className="flex items-center gap-2 border-b border-line px-6 py-3">
      <Settings size={16} className="text-muted" />
      <h2 className="font-medium">{tr("Inställningar")}</h2>
      <span className="truncate text-xs text-muted">{project.name}</span>
      <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
        <X size={18} />
      </button>
    </header>

    <div className={`flex-1 space-y-8 overflow-y-auto px-6 py-6 ${pending ? "opacity-70" : ""}`}>
      {error && (
        <Notice tone="error">{error}</Notice>
      )}

      <Field label={tr("Status")} hint={project.status === "pausat" ? tr("Pausade projekt syns bara under Projekt.") : undefined}>
        <Choice
          label={tr("Status")}
          value={project.status === "pausat" ? "pausat" : "aktivt"}
          options={[
            ["aktivt", tr("Aktivt")],
            ["pausat", tr("Pausat")],
          ]}
          onChange={(status) => run(() => updateProjectSettings(project.id, { status }))}
        />
      </Field>

      <Field label={tr("Arbetssätt")} hint={project.work_mode === "continuous" ? tr("Inga sprintar – allt som inte är klart ligger på brädet.") : undefined}>
        <Choice
          label={tr("Arbetssätt")}
          value={project.work_mode}
          options={[
            ["sprint", tr("Sprintar")],
            ["continuous", tr("Löpande")],
          ]}
          onChange={(work_mode) => run(() => updateProjectSettings(project.id, { work_mode }))}
        />
      </Field>

      <label className="flex cursor-pointer items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium">{tr("Debiterbar kund")}</span>
          <span className="block text-xs text-muted">
            {project.billable ? tr("Tid kan faktureras kunden.") : tr("Tid faktureras aldrig – valet syns inte vid tidrapportering.")}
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

      {project.billable && <HourlyRate key={project.hourly_rate ?? "none"} project={project} run={run} />}

      <Budget key={project.budget ?? "none"} project={project} run={run} />

      <Field label={tr("Projektledare")}>
        <SearchSelect
          label={tr("Projektledare")}
          placeholder={tr("Välj person…")}
          emptyLabel={tr("Ingen projektledare")}
          options={personOptions}
          value={project.project_manager_id ?? ""}
          onChange={(id) => run(() => updateProjectSettings(project.id, { project_manager_id: id || null }))}
        />
      </Field>

      <DriveFolder key={project.drive_folder_id ?? "none"} project={project} run={run} />

      <Subprojects projectId={project.id} items={subprojects} run={run} />
    </div>
    </Slideover>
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

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return <Segmented label={label} value={value} onChange={onChange} options={options.map(([key, text]) => ({ value: key, label: text }))} />;
}

/** Timpris i kr. Används i Statistik > Intäkter (bara debiterbar tid räknas). */
function HourlyRate({ project, run }: { project: Project; run: Run }) {
  const tr = useT();
  const [text, setText] = useState(project.hourly_rate == null ? "" : String(project.hourly_rate).replace(".", ","));
  const save = () => {
    const clean = text.trim().replace(/\s/g, "").replace(",", ".");
    const value = clean === "" ? null : Number(clean);
    if (value === project.hourly_rate || (value !== null && Number.isNaN(value))) return;
    run(() => updateProjectSettings(project.id, { hourly_rate: value }));
  };
  return (
    <Field label={tr("Timpris")}>
      <div className="relative">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          inputMode="decimal"
          placeholder="0"
          aria-label={tr("Timpris")}
          className="w-full rounded-lg border border-line py-1.5 pl-3 pr-16 text-sm tabular-nums outline-none focus:border-primary"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{tr("kr/timme")}</span>
      </div>
    </Field>
  );
}

/** Budget i kr. Går att överskrida – intäkten jämförs med budgeten under Statistik. */
function Budget({ project, run }: { project: Project; run: Run }) {
  const tr = useT();
  const [text, setText] = useState(project.budget == null ? "" : String(project.budget).replace(".", ","));
  const save = () => {
    const clean = text.trim().replace(/\s/g, "").replace(",", ".");
    const value = clean === "" ? null : Number(clean);
    if (value === project.budget || (value !== null && Number.isNaN(value))) return;
    run(() => updateProjectSettings(project.id, { budget: value }));
  };
  return (
    <Field label={tr("Budget")} hint={tr("Går att överskrida – syns under Statistik när den gör det.")}>
      <div className="relative">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          inputMode="decimal"
          placeholder="0"
          aria-label={tr("Budget")}
          className="w-full rounded-lg border border-line py-1.5 pl-3 pr-10 text-sm tabular-nums outline-none focus:border-primary"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{tr("kr")}</span>
      </div>
    </Field>
  );
}

/** Google Drive-mapp: allt i mappen (och undermappar) visas under Dokument. */
function DriveFolder({ project, run }: { project: Project; run: Run }) {
  const tr = useT();
  const [text, setText] = useState("");
  return (
    <Field label={tr("Google Drive-mapp")} hint={tr("Allt i mappen och dess undermappar visas automatiskt under Dokument.")}>
      {project.drive_folder_id ? (
        <div className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
          <FolderOpen size={16} className="shrink-0 text-muted" />
          <a
            href={`https://drive.google.com/drive/folders/${project.drive_folder_id}`}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 flex-1 truncate hover:underline"
          >
            {project.drive_folder_name ?? tr("Google Drive-mapp")}
          </a>
          <button
            type="button"
            onClick={() => run(() => setProjectDriveFolder(project.id, ""))}
            className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-subtle hover:text-alert"
          >
            {tr("Koppla bort")}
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
            aria-label={tr("Länk till Drive-mappen")}
            className="min-w-0 flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {tr("Koppla")}
          </button>
        </form>
      )}
    </Field>
  );
}

/** Subprojekt, t.ex. "Bolån" och "Retainer". Bara för fakturering och tidrapportering. */
function Subprojects({ projectId, items, run }: { projectId: string; items: Subproject[]; run: Run }) {
  const tr = useT();
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <p className="text-sm font-medium">{tr("Projekt")}</p>
      <p className="mt-0.5 text-xs text-muted">{tr("För fakturering och tidrapportering. Finns det projekt väljer man ett när man registrerar tid.")}</p>
      {items.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
          {items.map((sp) => (
            <li key={sp.id} className="group flex items-center gap-2 px-3 py-1.5 text-sm">
              <input
                defaultValue={sp.name}
                aria-label={tr("Namn på {name}", { name: sp.name })}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next && next !== sp.name) run(() => updateSubproject(projectId, sp.id, { name: next }));
                  else e.target.value = sp.name;
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className={`min-w-0 flex-1 rounded px-1 py-0.5 outline-none hover:bg-subtle focus:bg-subtle ${sp.active ? "" : "text-muted line-through"}`}
              />
              <SubprojectRate key={sp.hourly_rate ?? "none"} projectId={projectId} subproject={sp} run={run} />
              <button
                type="button"
                onClick={() => run(() => updateSubproject(projectId, sp.id, { active: !sp.active }))}
                className="rounded-md px-2 py-0.5 text-xs text-muted hover:bg-subtle hover:text-ink"
              >
                {sp.active ? tr("Avsluta") : tr("Återaktivera")}
              </button>
              <button
                type="button"
                aria-label={tr("Ta bort {name}", { name: sp.name })}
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
            placeholder={tr("Namn, t.ex. Retainer")}
            aria-label={tr("Namn på nytt projekt")}
            className="min-w-0 flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
          />
          <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover">
            {tr("Lägg till")}
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
        >
          <Plus size={13} />
          {tr("Lägg till projekt")}
        </button>
      )}
    </div>
  );
}

/** Eget timpris per subprojekt – tomt ärver projektets. 0 kr gör att "Ej deb." syns vid tidrapportering. */
function SubprojectRate({ projectId, subproject, run }: { projectId: string; subproject: Subproject; run: Run }) {
  const tr = useT();
  const [text, setText] = useState(subproject.hourly_rate == null ? "" : String(subproject.hourly_rate).replace(".", ","));
  const save = () => {
    const clean = text.trim().replace(/\s/g, "").replace(",", ".");
    const value = clean === "" ? null : Number(clean);
    if (value === subproject.hourly_rate || (value !== null && Number.isNaN(value))) return;
    run(() => updateSubproject(projectId, subproject.id, { hourly_rate: value }));
  };
  return (
    <div className="relative shrink-0">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        inputMode="decimal"
        placeholder={tr("Ärver")}
        title={tr("Eget timpris – tomt ärver projektets")}
        aria-label={tr("Timpris för {name}", { name: subproject.name })}
        className="w-20 rounded px-1.5 py-0.5 text-right text-xs tabular-nums outline-none hover:bg-subtle focus:bg-subtle"
      />
    </div>
  );
}
