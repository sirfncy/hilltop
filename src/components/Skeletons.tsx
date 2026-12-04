/** Skelett som visas medan data läses in. Använder bara neutrala tokens. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-line/70 ${className}`} aria-hidden />;
}

function Header({ actions = false }: { actions?: boolean }) {
  return (
    <div className="flex items-end justify-between gap-4 pb-8">
      <div className="space-y-2.5">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-7 w-56" />
      </div>
      {actions && <Skeleton className="h-9 w-32" />}
    </div>
  );
}

/** Rubrik + lista med rader (projekt, användare, inställningar …) */
export function ListSkeleton({ rows = 6, header = true }: { rows?: number; header?: boolean }) {
  return (
    <div role="status" aria-label="Laddar" className="fade-in">
      {header && <Header actions />}
      <div className="space-y-2.5">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full bg-surface" />
        ))}
      </div>
    </div>
  );
}

/** Rubrik + veckoraster (veckoplan, tid, allokering) */
export function GridSkeleton() {
  return (
    <div role="status" aria-label="Laddar" className="fade-in">
      <Header actions />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-72 bg-surface" />
        ))}
      </div>
    </div>
  );
}

/** Rubrik + kolumner (bräde) */
export function BoardSkeleton() {
  return (
    <div role="status" aria-label="Laddar" className="fade-in flex h-full flex-col">
      <Header actions />
      <div className="flex flex-1 gap-4 overflow-hidden">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="w-72 shrink-0 space-y-2.5 rounded-xl bg-subtle p-3">
            <Skeleton className="h-4 w-24" />
            {Array.from({ length: 3 - (i % 2) }, (_, j) => (
              <Skeleton key={j} className="h-20 w-full bg-surface" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Innehåll i sidopanelen */
export function PanelSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Laddar">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}
