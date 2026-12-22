"use client";

import { useT } from "@/components/LocaleProvider";
import { Segmented } from "@/components/Segmented";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { FolderOpen, Plus, Settings, Trash2, X } from "lucide-react";
import { SearchSelect } from "@/components/SearchSelect";
import type { Person, Project, Subproject } from "@/lib/types";
import {
  createSubproject,
  deleteSubproject,
  setProjectDriveFolder,
  updateProjectCode,
  updateProjectSettings,
  updateSubproject,
} from "../actions";
import { Notice } from "@/components/Notice";
import { safeAction } from "@/lib/safeAction";

type Run = (action: () => Promise<{ error?: string }>) => void;

/**
 * Panelens öppna läge och flik ligger utanför komponenten, så att panelen står kvar öppen
 * om sidan ritas om efter en ändring (t.ex. när ett nytt projekt läggs till).
 */
const remembered: { openFor: string | null; tab: Tab } = { openFor: null, tab: "general" };
type Tab = "general" | "projects";

/** Sparar läget (anropas bara från klick, aldrig under ritningen) */
function rememberOpen(projectId: string | null) {
  remembered.openFor = projectId;
  if (!projectId) remembered.tab = "general";
}
function rememberTab(tab: Tab) {
  remembered.tab = tab;
}

/** Kugghjul (bara för admin) som öppnar projektets inställningar i en sidopanel. */
export function ProjectSettingsButton({
  project,
  people,
  subprojects,
  openNow = false,
}: {
  project: Project;
  people: Person[];
  subprojects: Subproject[];
  /** Nyss skapad kund: inställningarna öppnas direkt (bara den här gången) */
  openNow?: boolean;
}) {
  const tr = useT();
  const [open, setOpenState] = useState(() => openNow || remembered.openFor === project.id);
  // Ta bort ?ny=1 ur adressen, så att inställningarna inte öppnas igen vid omladdning
  useEffect(() => {
    if (!openNow) return;
    rememberOpen(project.id);
    const url = new URL(window.location.href);
    url.searchParams.delete("ny");
    window.history.replaceState(window.history.state, "", url);
  }, [openNow, project.id]);
  const setOpen = (next: boolean) => {
    rememberOpen(next ? project.id : null);
    setOpenState(next);
  };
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
  const [tab, setTabState] = useState<Tab>(remembered.tab);
  const setTab = (next: Tab) => {
    rememberTab(next);
    setTabState(next);
  };

  const run: Run = (action) =>
    startTransition(async () => {
      const res = await safeAction(action());
      setError(res.error ?? null);
    });

  // Inställningarna slår om direkt och sparas i bakgrunden. Annars syns ändringen först när hela
  // kundsidan (med Drive-filer m.m.) laddats om, vilket kan ta flera sekunder.
  const [current, patchCurrent] = useOptimistic(project, (p: Project, patch: Partial<Project>) => ({ ...p, ...patch }));
  const [, startSave] = useTransition();
  const save = (patch: Parameters<typeof updateProjectSettings>[1]) =>
    startSave(async () => {
      patchCurrent(patch);
      const res = await safeAction(updateProjectSettings(project.id, patch));
      setError(res.error ?? null);
    });

  const personOptions = people.map((p) => ({ value: p.id, label: p.full_name ?? p.email ?? tr("Okänd") }));
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "general", label: tr("Allmänt") },
    { key: "projects", label: tr("Projekt"), count: subprojects.length },
  ];

  return (
    <Slideover onClose={onClose} closing={closing} label={tr("Projektinställningar")} width={480}>
    <header className="border-b border-line px-6 pt-3">
      <div className="flex items-center gap-2">
        <Settings size={16} className="text-muted" />
        <h2 className="font-medium">{tr("Inställningar")}</h2>
        <span className="truncate text-xs text-muted">{project.name}</span>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </div>
      <div role="tablist" aria-label={tr("Inställningar")} className="mt-3 flex gap-6">
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            aria-selected={x.key === tab}
            onClick={() => setTab(x.key)}
            className={`-mb-px inline-flex items-center gap-1.5 rounded-none border-b-[3px] pb-2.5 text-sm transition-colors ${
              x.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {x.label}
            {!!x.count && <span className="text-xs text-muted">{x.count}</span>}
          </button>
        ))}
      </div>
    </header>

    <div role="tabpanel" className={`flex-1 space-y-8 overflow-y-auto px-6 py-6 ${pending ? "opacity-70" : ""}`}>
      {error && (
        <Notice tone="error">{error}</Notice>
      )}

      {tab === "general" ? (
        <>
          <CodeField key={project.code ?? "none"} projectId={project.id} code={project.code} />

          <Field label={tr("Status")} hint={current.status === "pausat" ? tr("Pausade projekt syns bara under Projekt.") : undefined}>
            <Choice
              label={tr("Status")}
              value={current.status === "pausat" ? "pausat" : "aktivt"}
              options={[
                ["aktivt", tr("Aktivt")],
                ["pausat", tr("Pausat")],
              ]}
              onChange={(status) => save({ status })}
            />
          </Field>

          <Field label={tr("Arbetssätt")}>
            <Choice
              label={tr("Arbetssätt")}
              value={current.work_mode}
              options={[
                ["sprint", tr("Sprintar")],
                ["continuous", tr("Löpande")],
              ]}
              onChange={(work_mode) => save({ work_mode })}
            />
          </Field>

          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-line px-3 py-2.5 hover:border-line-strong">
            <span>
              <span className="block text-sm font-medium">{tr("Debiterbar kund")}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={current.billable}
              onChange={(e) => save({ billable: e.target.checked })}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-line px-3 py-2.5 hover:border-line-strong">
            <span>
              <span className="block text-sm font-medium">{tr("Support")}</span>
              <span className="block text-xs text-muted">{tr("Kunden och alla dess personer ser Support-fliken och kan skapa ärenden.")}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={current.support_enabled}
              onChange={(e) => save({ support_enabled: e.target.checked })}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-surface after:shadow after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
            />
          </label>

          {current.billable && (
            <>
              <Field label={tr("Timpris")}>
                <MoneyInput
                  key={`rate-${project.hourly_rate ?? "none"}`}
                  value={project.hourly_rate}
                  unit={tr("kr/timme")}
                  label={tr("Timpris")}
                  onSave={(hourly_rate) => run(() => updateProjectSettings(project.id, { hourly_rate }))}
                />
              </Field>
            </>
          )}

          <Field label={tr("Projektledare")}>
            <SearchSelect
              label={tr("Projektledare")}
              placeholder={tr("Välj person…")}
              emptyLabel={tr("Ingen projektledare")}
              options={personOptions}
              value={current.project_manager_id ?? ""}
              onChange={(id) => save({ project_manager_id: id || null })}
            />
          </Field>

          <DriveFolder key={project.drive_folder_id ?? "none"} project={project} run={run} />
        </>
      ) : (
        <Subprojects projectId={project.id} billable={current.billable} projectRate={project.hourly_rate} items={subprojects} run={run} />
      )}
    </div>
    </Slideover>
  );
}

/** Kundens nyckel (t.ex. WEB). Sparas när fältet lämnas eller med Enter; fel visas direkt under fältet. */
function CodeField({ projectId, code }: { projectId: string; code: string | null }) {
  const tr = useT();
  const [value, setValue] = useState(code ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const save = () => {
    if (value === (code ?? "")) return setError(null);
    startTransition(async () => {
      const res = await safeAction(updateProjectCode(projectId, value));
      setError(res.error ?? null);
    });
  };
  return (
    <Field label={tr("Nyckel")}>
      <input
        value={value}
        onChange={(e) => setValue(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3))}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
          }
          if (e.key === "Escape" && value !== (code ?? "")) {
            e.stopPropagation();
            setValue(code ?? "");
            setError(null);
          }
        }}
        aria-label={tr("Nyckel")}
        aria-invalid={!!error || undefined}
        className={`w-32 rounded-lg border bg-surface px-3 py-1.5 text-sm font-medium tracking-wide outline-none focus:border-primary ${error ? "border-alert" : "border-line"} ${pending ? "opacity-70" : ""}`}
      />
      {error && <p className="mt-1.5 text-xs text-alert">{error}</p>}
    </Field>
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

/** Belopp i kr (timpris eller budget). Tomt = inget värde. Sparas när fältet lämnas. */
function MoneyInput({
  value,
  unit,
  label,
  placeholder = "0",
  onSave,
}: {
  value: number | null;
  unit: string;
  label: string;
  placeholder?: string;
  onSave: (value: number | null) => void;
}) {
  const [text, setText] = useState(value == null ? "" : String(value).replace(".", ","));
  const save = () => {
    const clean = text.trim().replace(/\s/g, "").replace(",", ".");
    const next = clean === "" ? null : Number(clean);
    if (next === value || (next !== null && Number.isNaN(next))) return;
    onSave(next);
  };
  return (
    <div className="relative">
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        inputMode="decimal"
        placeholder={placeholder}
        aria-label={label}
        className="w-full rounded-lg border border-line bg-surface py-1.5 pl-3 pr-20 text-sm tabular-nums outline-none focus:border-primary"
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{unit}</span>
    </div>
  );
}

/** Google Drive-mapp: allt i mappen (och undermappar) visas under Dokument. */
function DriveFolder({ project, run }: { project: Project; run: Run }) {
  const tr = useT();
  const [text, setText] = useState("");
  return (
    <Field label={tr("Google Drive-mapp")}>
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

/**
 * Subprojekt, t.ex. "Bolån" och "Retainer" – för fakturering och tidrapportering.
 * Borttagna försvinner ur listan och tidrapporteringen, men redan registrerad tid finns kvar under Statistik.
 */
function Subprojects({ projectId, billable, projectRate, items, run }: { projectId: string; billable: boolean; projectRate: number | null; items: Subproject[]; run: Run }) {
  const tr = useT();
  const [name, setName] = useState("");
  return (
    <div className="space-y-3">
      {items.length === 0 && (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-subtle text-muted">
            <FolderOpen size={22} aria-hidden />
          </span>
          <div>
            <p className="text-sm font-medium">{tr("Inga projekt än.")}</p>
            <p className="mt-1 text-sm text-muted">{tr("Lägg till ett projekt, t.ex. Retainer, för att rapportera tid och sätta budget.")}</p>
          </div>
        </div>
      )}
      {items.map((sp) => (
        <SubprojectCard key={sp.id} projectId={projectId} billable={billable} projectRate={projectRate} subproject={sp} run={run} />
      ))}
      <form
        className="flex gap-2 pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          run(() => createSubproject(projectId, name));
          setName("");
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={tr("Namn, t.ex. Retainer")}
          aria-label={tr("Namn på nytt projekt")}
          className="min-w-0 flex-1 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          <Plus size={14} />
          {tr("Lägg till")}
        </button>
      </form>
    </div>
  );
}

/** Tomt timpris ärver kundens – det värdet visas som ljus text i fältet. */
function SubprojectCard({
  projectId,
  billable,
  projectRate,
  subproject: sp,
  run,
}: {
  projectId: string;
  billable: boolean;
  projectRate: number | null;
  subproject: Subproject;
  run: Run;
}) {
  const tr = useT();
  return (
    <div className="rounded-xl border border-line p-4">
      <div className="flex items-center gap-2">
        <input
          defaultValue={sp.name}
          aria-label={tr("Namn på {name}", { name: sp.name })}
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next && next !== sp.name) run(() => updateSubproject(projectId, sp.id, { name: next }));
            else e.target.value = sp.name;
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={`-mx-1.5 min-w-0 flex-1 rounded-md px-1.5 py-1 text-sm font-medium outline-none hover:bg-subtle focus:bg-subtle ${sp.active ? "" : "text-muted"}`}
        />
        {!sp.active && (
          <button
            type="button"
            onClick={() => run(() => updateSubproject(projectId, sp.id, { active: true }))}
            className="rounded-md px-2 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
          >
            {tr("Återaktivera")}
          </button>
        )}
        <button
          type="button"
          aria-label={tr("Ta bort {name}", { name: sp.name })}
          title={tr("Ta bort")}
          onClick={() => run(() => deleteSubproject(projectId, sp.id))}
          className="grid size-7 place-items-center rounded-md text-muted hover:bg-subtle hover:text-alert"
        >
          <Trash2 size={15} />
        </button>
      </div>
      {billable && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs text-muted">{tr("Timpris")}</span>
            <MoneyInput
              key={`rate-${sp.hourly_rate ?? "none"}`}
              value={sp.hourly_rate}
              unit={tr("kr/timme")}
              placeholder={projectRate == null ? "0" : String(projectRate).replace(".", ",")}
              label={tr("Timpris för {name}", { name: sp.name })}
              onSave={(hourly_rate) => run(() => updateSubproject(projectId, sp.id, { hourly_rate }))}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-muted">{tr("Budget")}</span>
            <MoneyInput
              key={`budget-${sp.budget ?? "none"}`}
              value={sp.budget}
              unit={tr("kr")}
              label={tr("Budget för {name}", { name: sp.name })}
              onSave={(budget) => run(() => updateSubproject(projectId, sp.id, { budget }))}
            />
          </label>
        </div>
      )}
    </div>
  );
}
