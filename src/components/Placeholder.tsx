"use client";

import { useT } from "./LocaleProvider";
import { PageHeader } from "./PageHeader";

/** Tillfällig sida för vyer som inte är byggda än. Texterna skickas in på svenska och översätts här. */
export function Placeholder({ title, description, ideas }: { title: string; description: string; ideas: string[] }) {
  const tr = useT();
  return (
    <div className="page">
      <PageHeader title={tr(title)} />
      <div className="max-w-xl rounded-xl border border-line bg-surface p-8">
        <p className="text-ink-2">{tr(description)}</p>
        <ul className="mt-5 list-disc space-y-1.5 pl-5 text-muted marker:text-line-strong">
          {ideas.map((i) => (
            <li key={i}>{tr(i)}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
