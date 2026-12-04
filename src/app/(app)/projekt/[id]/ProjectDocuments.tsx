"use client";

import { useState, useTransition } from "react";
import { ArrowUpRight, FileSpreadsheet, FileText, Link2, Presentation, Trash2 } from "lucide-react";
import { addProjectDocument, deleteProjectDocument } from "@/lib/actions/projectExtras";
import type { ProjectDocument } from "@/lib/data/projectExtras";

const ICON = { doc: FileText, sheet: FileSpreadsheet, slides: Presentation, other: Link2 };
const KIND = { doc: "Google Docs", sheet: "Google Sheets", slides: "Google Slides", other: "Länk" };

/** Kravspecar, mötesanteckningar och kalkylark för projektet – länkar till Google Drive. */
export function ProjectDocuments({ projectId, documents }: { projectId: string; documents: ProjectDocument[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");

  return (
    <section className="space-y-4">
      <p className="text-sm text-muted">Klistra in länken från Google Docs eller Sheets (Dela → Kopiera länk). Alla i projektet hittar dem här.</p>
      {error && (
        <p role="alert" className="rounded-md border border-alert/40 bg-surface px-3 py-2 text-sm">
          {error}
        </p>
      )}
      <ul className={`divide-y divide-line rounded-xl border border-line bg-surface ${pending ? "opacity-70" : ""}`}>
        {documents.length === 0 && <li className="px-5 py-4 text-sm text-muted">Inga dokument än.</li>}
        {documents.map((d) => {
          const Icon = ICON[d.kind];
          return (
            <li key={d.id} className="group flex items-center gap-3 px-5 py-2.5">
              <Icon size={18} className="shrink-0 text-muted" />
              <a href={d.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 hover:underline">
                <span className="block truncate text-sm">{d.title}</span>
                <span className="block text-xs text-muted">{KIND[d.kind]}</span>
              </a>
              <ArrowUpRight size={14} className="shrink-0 text-muted" />
              <button
                type="button"
                aria-label={`Ta bort ${d.title}`}
                onClick={() =>
                  startTransition(async () => {
                    const res = await deleteProjectDocument(projectId, d.id);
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
            const res = await addProjectDocument(projectId, title, url);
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
          aria-label="Länk"
          className="min-w-64 flex-[2] rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
        />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Namn, t.ex. Kravspec"
          aria-label="Namn"
          className="min-w-40 flex-1 rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={!url.trim() || pending}
          className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          Lägg till
        </button>
      </form>
    </section>
  );
}
