"use client";

import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { Suspense, use, useState, useTransition } from "react";
import { ArrowUpRight, File, FileImage, FileSpreadsheet, FileText, FolderOpen, Link2, NotebookPen, Presentation, Search, Trash2 } from "lucide-react";
import { addProjectDocument, deleteProjectDocument } from "@/lib/actions/projectExtras";
import type { DriveListing, ProjectDocument } from "@/lib/data/projectExtras";
import type { Note } from "@/lib/data/notes";
import { Notice } from "@/components/Notice";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";
import { openNote } from "@/lib/dockEvents";
import { safeAction } from "@/lib/safeAction";

const ICON = { doc: FileText, sheet: FileSpreadsheet, slides: Presentation, other: Link2 };
const KIND = { doc: "Google Docs", sheet: "Google Sheets", slides: "Google Slides", other: "Länk" };

/** Kravspecar, mötesanteckningar och kalkylark för projektet – länkar till Google Drive. */
export function ProjectDocuments({
  projectId,
  documents,
  drive,
  driveFolder,
  notes = [],
}: {
  projectId: string;
  documents: ProjectDocument[];
  /** Filer ur projektets Drive-mapp (null = ingen mapp kopplad) */
  /** Filer ur Drive-mappen – hämtas medan fliken redan visas (null = ingen mapp kopplad) */
  drive: Promise<DriveListing | null> | null;
  driveFolder: { id: string; name: string | null } | null;
  /** Anteckningar som delats med projektet */
  notes?: Note[];
}) {
  const tz = useTimeZone();
  const tr = useT();
  const locale = useLocale();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  // Sökningen filtrerar alla flikar på en gång; tomt = allt syns
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const match = (text: string) => !q || text.toLowerCase().includes(q);
  const shownDocs = documents.filter((d) => match(`${d.title} ${d.url}`));
  const shownNotes = notes.filter((n) => match(n.body));

  // Varje sort av dokument får en egen flik, så att inget hamnar långt ner. Tomma sorter visas inte (utom Länkar, där man lägger till).
  const tabs = [
    ...(driveFolder ? [{ key: "files", label: tr("Filer"), count: 0, drive: true }] : []),
    ...(notes.length > 0 ? [{ key: "notes", label: tr("Anteckningar"), count: shownNotes.length, drive: false }] : []),
    { key: "links", label: tr("Länkar"), count: shownDocs.length, drive: false },
  ];
  const [picked, setPicked] = useState(tabs[0].key);
  const tab = tabs.some((x) => x.key === picked) ? picked : tabs[0].key;

  return (
    <div className="space-y-6">
      <div className="relative max-w-sm">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr("Sök dokument…")}
          aria-label={tr("Sök dokument")}
          className="h-[38px] w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </div>
      {tabs.length > 1 && (
      <div role="tablist" aria-label={tr("Dokumenttyp")} className="flex gap-6 overflow-x-auto border-b border-line">
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            aria-selected={x.key === tab}
            onClick={() => setPicked(x.key)}
            className={`-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-none border-b-[3px] pb-3 text-sm transition-colors ${
              x.key === tab ? "border-primary font-medium text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {x.label}
            {x.drive ? (
              <Suspense fallback={null}>
                <DriveCount drive={drive} query={q} />
              </Suspense>
            ) : (
              x.count > 0 && <span className="text-xs text-muted">{x.count}</span>
            )}
          </button>
        ))}
      </div>
      )}

      {tab === "notes" && (
        <section>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {shownNotes.length === 0 && <li className="px-5 py-4 text-sm text-muted">{tr("Inga träffar")}</li>}
            {shownNotes.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => openNote(n.id)} className="group flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-subtle">
                  <NotebookPen size={18} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm group-hover:underline">{n.body.trim().split("\n")[0]}</span>
                    <span className="block text-xs text-muted">
                      {n.author_name ?? tr("Okänd")} · {formatInTz(n.created_at, tz, { day: "numeric", month: "short", year: "numeric" }, dateLocale(locale))}
                    </span>
                  </span>
                  <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{tr("Anteckning")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === "files" && driveFolder && (
        <Suspense fallback={<DriveLoading name={driveFolder.name} />}>
          <DriveFiles projectId={projectId} folder={driveFolder} drive={drive} query={q} />
        </Suspense>
      )}
      {tab === "links" && (
    <section className="space-y-4">
      {error && (
        <Notice tone="error">{error}</Notice>
      )}
      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {shownDocs.length === 0 && <li className="px-5 py-4 text-sm text-muted">{q ? tr("Inga träffar") : tr("Inga dokument än.")}</li>}
        {shownDocs.map((d) => {
          const Icon = ICON[d.kind];
          return (
            <li key={d.id} className="group flex items-center gap-3 px-5 py-2.5">
              <Icon size={18} className="shrink-0 text-muted" />
              <a href={d.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 hover:underline">
                <span className="block truncate text-sm">{d.title}</span>
                <span className="block text-xs text-muted">{tr(KIND[d.kind])}</span>
              </a>
              <ArrowUpRight size={14} className="shrink-0 text-muted" />
              <button
                type="button"
                aria-label={tr("Ta bort {name}", { name: d.title })}
                onClick={() =>
                  startTransition(async () => {
                    const res = await safeAction(deleteProjectDocument(projectId, d.id));
                    setError(res.error ?? null);
                  })
                }
                className="rounded-md p-1.5 text-muted opacity-0 hover:bg-subtle hover:text-alert focus:opacity-100 group-hover:opacity-100"
              >
                <Trash2 size={15} />
              </button>
            </li>
          );
        })}
      </ul>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startTransition(async () => {
            const res = await safeAction(addProjectDocument(projectId, title, url));
            setError(res.error ?? null);
            if (!res.error) {
              setUrl("");
              setTitle("");
            }
          });
        }}
      >
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://docs.google.com/…"
          aria-label={tr("Länk")}
          className="min-w-64 flex-[2] rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
        />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={tr("Namn, t.ex. Kravspec")}
          aria-label={tr("Namn")}
          className="min-w-40 flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={!url.trim() || pending}
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {tr("Lägg till")}
        </button>
      </form>
    </section>
      )}
    </div>
  );
}

const DRIVE_ICON = { doc: FileText, sheet: FileSpreadsheet, slides: Presentation, pdf: FileText, image: FileImage, folder: FolderOpen, other: File };
const DRIVE_KIND = { doc: "Google Docs", sheet: "Google Sheets", slides: "Google Slides", pdf: "PDF", image: "Bild", folder: "Mapp", other: "Fil" };

type DrivePromise = Promise<DriveListing | null> | null;

/** Filerna som matchar sökningen (alla när sökfältet är tomt) */
function filterDrive(listing: DriveListing | null, q: string) {
  if (!listing || !q) return listing;
  return { ...listing, files: listing.files.filter((f) => `${f.name} ${f.path}`.toLowerCase().includes(q)) };
}

/** Antal filer på fliken – dyker upp när Drive har svarat */
function DriveCount({ drive, query }: { drive: DrivePromise; query: string }) {
  const n = filterDrive(drive ? use(drive) : null, query)?.files.length ?? 0;
  return n > 0 ? <span className="text-xs text-muted">{n}</span> : null;
}

/** Visas medan Drive-mappen läses */
function DriveLoading({ name }: { name: string | null }) {
  const tr = useT();
  return (
    <section className="space-y-3" aria-busy="true">
      <div className="flex items-center gap-2">
        <FolderOpen size={18} className="text-muted" />
        <h2 className="font-medium">{name ?? "Google Drive"}</h2>
        <span className="text-xs text-muted">{tr("Hämtar filer…")}</span>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex items-center gap-3 px-5 py-3">
            <span className="size-[18px] shrink-0 animate-pulse rounded bg-subtle" />
            <span className="h-3.5 animate-pulse rounded bg-subtle" style={{ width: `${55 - i * 8}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Allt i projektets Google Drive-mapp – läses in automatiskt med ditt Google-konto. */
function DriveFiles({
  projectId,
  folder,
  drive: pending,
  query,
}: {
  projectId: string;
  folder: { id: string; name: string | null };
  drive: DrivePromise;
  /** Sökning: tom lista betyder då inga träffar, inte tom mapp */
  query: string;
}) {
  const drive = filterDrive(pending ? use(pending) : null, query);
  const filtering = Boolean(query);
  const tz = useTimeZone();
  const tr = useT();
  const locale = useLocale();
  const folderUrl = `https://drive.google.com/drive/folders/${folder.id}`;
  const files = drive?.files ?? [];
  const problem = drive?.problem;
  // Gruppera per undermapp (mappen själv först)
  const groups = new Map<string, typeof files>();
  for (const f of files) groups.set(f.path, [...(groups.get(f.path) ?? []), f]);

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <FolderOpen size={18} className="text-muted" />
        <h2 className="font-medium">{folder.name ?? "Google Drive"}</h2>
        <span className="text-xs text-muted">{files.length > 0 && (files.length === 1 ? tr("1 fil") : tr("{n} filer", { n: files.length }))}</span>
        <a href={folderUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-muted hover:text-ink hover:underline">
          {tr("Öppna i Drive")}
          <ArrowUpRight size={12} />
        </a>
      </div>

      {problem === "not_connected" || problem === "no_access" ? (
        <p className="rounded-xl border border-line bg-surface px-5 py-4 text-sm text-ink-2">
          {problem === "not_connected" ? tr("Koppla ditt Google-konto för att se filerna här.") : tr("Ditt Google-konto behöver få läsa Google Drive för att visa filerna här.")}{" "}
          <a href={`/api/google/connect?drive=${projectId}`} className="font-medium text-primary hover:underline">
            {problem === "not_connected" ? tr("Koppla Google") : tr("Ge Drive-behörighet")}
          </a>
        </p>
      ) : problem === "not_found" ? (
        <p className="rounded-xl border border-line bg-surface px-5 py-4 text-sm text-ink-2">
          {tr("Mappen hittades inte. Den kan ha tagits bort, eller så är den inte delad med dig.")}
        </p>
      ) : problem === "failed" ? (
        <p className="rounded-xl border border-line bg-surface px-5 py-4 text-sm text-ink-2">{tr("Filerna kunde inte läsas från Google Drive just nu.")}</p>
      ) : !drive ? (
        <p className="rounded-xl border border-line bg-surface px-5 py-4 text-sm text-muted">{tr("Filerna visas när Supabase och Google är kopplade.")}</p>
      ) : files.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface px-5 py-4 text-sm text-muted">{filtering ? tr("Inga träffar") : tr("Mappen är tom.")}</p>
      ) : (
        <div className="space-y-4">
          {[...groups.entries()].map(([path, list]) => (
            <div key={path || "root"}>
              {path && <p className="mb-1.5 px-1 text-xs font-medium text-muted">{path}</p>}
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {list.map((f) => {
                  const Icon = DRIVE_ICON[f.kind];
                  return (
                    <li key={f.id}>
                      <a href={f.url} target="_blank" rel="noreferrer" className="group flex items-center gap-3 px-5 py-2.5 hover:bg-subtle">
                        <Icon size={18} className="shrink-0 text-muted" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm group-hover:underline">{f.name}</span>
                          <span className="block text-xs text-muted">
                            {tr(DRIVE_KIND[f.kind])}
                            {f.modified && ` · ${tr("ändrad {date}", { date: formatInTz(f.modified, tz, { day: "numeric", month: "short" }, dateLocale(locale)) })}`}
                          </span>
                        </span>
                        <ArrowUpRight size={14} className="shrink-0 text-muted" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
