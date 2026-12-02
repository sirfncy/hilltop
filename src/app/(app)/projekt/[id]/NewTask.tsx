"use client";

import { useActionState, useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { createTask, type FormState } from "../actions";

/** Rad för att snabbt lägga till en task. Enter sparar, fältet töms och får fokus igen. */
export function NewTask({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState(
    (prev: FormState, formData: FormData) => createTask(projectId, prev, formData),
    undefined,
  );
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state && !state.error) {
      form.current?.reset();
      form.current?.querySelector("input")?.focus();
    }
  }, [state]);

  return (
    <form ref={form} action={action}>
      <label className="flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 focus-within:border-primary">
        <Plus size={16} className="text-muted" />
        <input
          name="title"
          disabled={pending}
          placeholder="Ny task – skriv och tryck Enter"
          aria-label="Ny task"
          className="flex-1 bg-transparent outline-none placeholder:text-muted focus-visible:outline-none"
        />
      </label>
      {state?.error && (
        <p role="alert" className="mt-2 text-sm text-alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
