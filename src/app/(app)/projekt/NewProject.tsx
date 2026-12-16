"use client";

import { useActionState, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { createProject } from "./actions";
import { Notice } from "@/components/Notice";
import { useT } from "@/components/LocaleProvider";
import { suggestCode } from "@/lib/prospects";

export function NewProject() {
  const tr = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const [state, action, pending] = useActionState(createProject, undefined);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          dialog.current?.showModal();
          // Namnfältet ska vara markerat, inte stängkrysset (dialogen fokuserar annars första knappen)
          nameInput.current?.focus();
        }}
        className="inline-flex h-[34px] items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover"
      >
        <Plus size={16} />
        {tr("Ny kund")}
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="new-project-title"
        className="m-auto w-full max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-scrim/20"
      >
        <form action={action} className="p-6">
          <div className="flex items-start justify-between">
            <h2 id="new-project-title" className="font-display text-lg font-medium">
              {tr("Ny kund")}
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label={tr("Stäng")}
              className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
            >
              <X size={16} />
            </button>
          </div>

          <label className="mt-5 block">
            <span className="block text-xs text-ink-2">{tr("Namn")}</span>
            <input
              ref={nameInput}
              name="name"
              required
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!codeTouched) setCode(suggestCode(e.target.value));
              }}
              placeholder={tr("t.ex. Ny webbplats – Kund AB")}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary"
            />
          </label>

          <label className="mt-4 block">
            <span className="block text-xs text-ink-2">{tr("Nyckel")}</span>
            <input
              name="code"
              required
              value={code}
              onChange={(e) => {
                setCodeTouched(true);
                setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10));
              }}
              placeholder="WEB"
              className="mt-1 w-32 rounded-lg border border-line px-3 py-2 font-medium tracking-wide outline-none focus:border-primary"
            />
          </label>

          {state?.error && (
            <Notice tone="error" className="mt-4">{state.error}</Notice>
          )}

          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle"
            >
              {tr("Avbryt")}
            </button>
            <button
              aria-busy={pending}
              type="submit"
              disabled={pending}
              className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
            >
              {pending ? tr("Skapar…") : tr("Skapa kund")}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
