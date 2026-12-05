"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { signIn, signInWithGoogle } from "./actions";
import { Notice } from "@/components/Notice";

const ERRORS: Record<string, string> = {
  inte_inbjuden: "Kontot är inte inbjudet till Hilltop. Be en admin om en inbjudan.",
  google: "Det gick inte att logga in med Google. Försök igen.",
};

type Mode = "google" | "password";

/** Anställda loggar främst in med Google, kunder med e-post och lösenord. */
export function LoginForm() {
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>("google");
  const [state, action, pending] = useActionState(signIn, null);
  const [googleState, googleAction, googlePending] = useActionState(signInWithGoogle, null);
  const urlError = ERRORS[params.get("fel") ?? ""];

  const input =
    "w-full rounded-lg border border-line bg-surface px-3 py-2.5 outline-none transition-colors placeholder:text-disabled-ink focus:border-primary";
  const primary =
    "w-full rounded-lg bg-primary py-2.5 font-medium text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";

  if (mode === "password") {
    return (
      <div>
        <button
          type="button"
          onClick={() => setMode("google")}
          className="-ml-1 mb-5 inline-flex items-center gap-1 rounded-md px-1 text-sm text-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-4" /> Tillbaka
        </button>
        <h2 className="text-xl font-semibold tracking-tight">Logga in med e-post</h2>
        <p className="mt-1 text-sm text-muted">Använd e-post och lösenord från din inbjudan.</p>
        <form action={action} className="mt-6 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm text-ink-2">E-post</span>
            <input name="email" type="email" required autoComplete="email" autoFocus placeholder="namn@foretag.se" className={input} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm text-ink-2">Lösenord</span>
            <input name="password" type="password" required autoComplete="current-password" className={input} />
          </label>
          {state?.error && <Notice tone="error">{state.error}</Notice>}
          <button disabled={pending} className={`${primary} mt-2`}>
            {pending ? "Loggar in…" : "Logga in"}
          </button>
        </form>
      </div>
    );
  }

  const error = googleState?.error ?? urlError;
  return (
    <div>
      <h2 className="text-xl font-semibold tracking-tight">Välkommen tillbaka</h2>
      <p className="mt-1 text-sm text-muted">Logga in för att fortsätta till Hilltop.</p>
      <div className="mt-6 space-y-3">
        <form action={googleAction}>
          <button
            disabled={googlePending}
            className="flex w-full items-center justify-center gap-3 rounded-lg border border-line-strong bg-surface py-2.5 font-medium text-ink transition-colors hover:bg-subtle disabled:cursor-not-allowed disabled:text-disabled-ink"
          >
            <GoogleLogo />
            {googlePending ? "Skickar vidare…" : "Fortsätt med Google"}
          </button>
        </form>
        <div className="flex items-center gap-3 py-1 text-xs text-muted">
          <span className="h-px flex-1 bg-line" />
          eller
          <span className="h-px flex-1 bg-line" />
        </div>
        <button
          type="button"
          onClick={() => setMode("password")}
          className="w-full rounded-lg border border-line bg-surface py-2.5 font-medium text-ink-2 transition-colors hover:bg-subtle hover:text-ink"
        >
          Logga in med e-post och lösenord
        </button>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
      <p className="mt-6 text-center text-xs text-muted">Hilltop kräver en inbjudan. Saknar du konto? Kontakta en admin.</p>
    </div>
  );
}

/** Googles logga – varumärkets egna färger, därför hårdkodade. */
function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
