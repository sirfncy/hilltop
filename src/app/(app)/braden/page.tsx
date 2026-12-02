import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getBoard, getBoards } from "@/lib/data/boards";
import { KanbanBoard } from "./KanbanBoard";

export const metadata = { title: "Bräden · Hilltop" };

export default function Page({ searchParams }: PageProps<"/braden">) {
  return (
    <Suspense fallback={<BoardSkeleton />}>
      <BoardView searchParams={searchParams} />
    </Suspense>
  );
}

function BoardSkeleton() {
  return (
    <div className="flex h-full flex-col px-10 py-10">
      <PageHeader eyebrow="Bräden" title="Laddar…" />
      <div className="flex flex-1 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="w-72 shrink-0 animate-pulse rounded-xl bg-subtle" />
        ))}
      </div>
    </div>
  );
}

async function BoardView({ searchParams }: Pick<PageProps<"/braden">, "searchParams">) {
  const { board: wanted } = await searchParams;
  const boards = await getBoards();
  const current = boards.find((b) => b.id === wanted) ?? boards[0];
  const board = current ? await getBoard(current.id) : null;

  return (
    <div className="flex h-full flex-col px-10 py-10">
      <PageHeader
        eyebrow={board?.project_name ?? "Bräden"}
        title={board?.name ?? "Bräden"}
        actions={
          boards.length > 1 && (
            <nav className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1" aria-label="Välj bräde">
              {boards.map((b) => (
                <Link
                  key={b.id}
                  href={`/braden?board=${b.id}`}
                  aria-current={b.id === board?.id ? "page" : undefined}
                  className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                    b.id === board?.id ? "bg-primary-soft font-medium text-primary" : "text-ink-2 hover:bg-subtle"
                  }`}
                >
                  {b.name}
                </Link>
              ))}
            </nav>
          )
        }
      />

      {board ? (
        <KanbanBoard key={board.id} columns={board.columns} cards={board.cards} />
      ) : (
        <div className="max-w-xl rounded-xl border border-line bg-surface p-8">
          <p className="text-ink-2">Det finns inga bräden än.</p>
          <p className="mt-2 text-muted">
            Ett bräde hör till ett projekt. Kör databasfilen <code>supabase/migrations/20261202120000_kanban.sql</code>{" "}
            så skapas ett första bräde.
          </p>
        </div>
      )}
    </div>
  );
}
