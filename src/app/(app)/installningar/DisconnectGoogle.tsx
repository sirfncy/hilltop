"use client";

import { useState, useTransition } from "react";
import { disconnectGoogle } from "./actions";

export function DisconnectGoogle() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="shrink-0 text-right">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await disconnectGoogle();
            setError(res.error ?? null);
          })
        }
        className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink disabled:opacity-50"
      >
        {pending ? "Kopplar från…" : "Koppla från"}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-alert">{error}</p>}
    </div>
  );
}
