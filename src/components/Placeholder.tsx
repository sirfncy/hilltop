import { PageHeader } from "./PageHeader";

/** Tillfällig sida för vyer som inte är byggda än. */
export function Placeholder({ title, description, ideas }: { title: string; description: string; ideas: string[] }) {
  return (
    <div className="px-10 py-10">
      <PageHeader title={title} />
      <div className="max-w-xl rounded-xl border border-line bg-surface p-8">
        <p className="text-ink-2">{description}</p>
        <ul className="mt-5 list-disc space-y-1.5 pl-5 text-muted marker:text-line-strong">
          {ideas.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
