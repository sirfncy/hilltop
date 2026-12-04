"use client";

import { useActionState } from "react";
import { signIn } from "./actions";
import { Notice } from "@/components/Notice";

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, null);
  const input = "w-full rounded-md border border-line bg-surface px-3 py-2 outline-none transition-colors focus:border-primary";
  return (
    <form action={action} className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs text-muted">E-post</span>
        <input name="email" type="email" required autoComplete="email" className={input} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs text-muted">Lösenord</span>
        <input name="password" type="password" required autoComplete="current-password" className={input} />
      </label>
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <button
        disabled={pending}
        className="mt-2 w-full rounded-md bg-primary py-2 font-medium text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
      >
        {pending ? "Loggar in…" : "Logga in"}
      </button>
    </form>
  );
}
