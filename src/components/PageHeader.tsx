export function PageHeader({ eyebrow, title, actions }: { eyebrow?: string; title: string; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-8">
      <div>
        {eyebrow && <p className="text-xs font-medium text-muted first-letter:uppercase">{eyebrow}</p>}
        <h1 className="mt-1.5 whitespace-nowrap font-display text-[28px] font-medium leading-tight tracking-tight">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
