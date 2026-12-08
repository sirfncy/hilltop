"use client";

import { useActionState, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { createProject } from "./actions";
import { Notice } from "@/components/Notice";
import { useT } from "@/components/LocaleProvider";

/** Föreslår en nyckel från namnet, t.ex. "Ny webbplats" → "NW", "Hilltop" → "HIL". */
function suggestCode(name: string) {
  const words = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) return "";
  const code = words.length === 1 ? words[0].slice(0, 3) : words.map((w) => w[0]).join("").slice(0, 4);
  return /^[A-Z]/.test(code) ? code : "";
}

export function NewProject() {
  const tr = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(createProject, undefined);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover"
      >
        <Plus size={16} />
        {tr("Nytt projekt")}
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="new-project-title"
        className="m-auto w-full max-w-md rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-scrim/20"
      >
        <form action={action} className="p-6">
          <div className="flex items-start justify-between">
            <h2 id="new-project-title" className="font-display text-lg font-medium">
              {tr("Nytt projekt")}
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
            <span className="mt-1 block text-xs text-muted">
              {tr("Används i tasknummer, t.ex. {code}-1. Går inte att ändra senare.", { code: code || "WEB" })}
            </span>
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
              {pending ? tr("Skapar…") : tr("Skapa projekt")}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
