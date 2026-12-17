"use client";

import { useActionState, useEffect, useState } from "react";
import { isDesktopApp } from "@/lib/desktop";
import { useSearchParams } from "next/navigation";
import { signIn, signInWithGoogle } from "./actions";
import Link from "next/link";
import { Notice } from "@/components/Notice";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";

const ERRORS: Record<string, string> = {
  inte_inbjuden: "Kontot är inte inbjudet till Hilltop. Be en admin om en inbjudan.",
  google: "Det gick inte att logga in med Google. Försök igen.",
};

/** Google och e-post/lösenord visas direkt. */
export function LoginForm() {
  const params = useSearchParams();
  const locale = useClientLocale();
  const tr = (text: string) => t(locale, text);
  const [state, action, pending] = useActionState(signIn, null);
  const [googleState, googleAction, googlePending] = useActionState(signInWithGoogle, null);
  const urlError = ERRORS[params.get("fel") ?? ""];
  const next = params.get("next") ?? "";
  // I Mac-appen stoppar Google inloggning i fönstret – där sker den i den vanliga webbläsaren
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- appen syns bara i klienten
    setDesktop(isDesktopApp());
  }, []);

  const input =
    "w-full rounded-lg border border-line bg-surface px-3 py-2.5 outline-none transition-colors placeholder:text-disabled-ink focus:border-primary";
  const primary =
    "w-full rounded-lg bg-primary py-2.5 font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";

  const error = googleState?.error ?? (urlError ? tr(urlError) : undefined);
  return (
    <div>
      <form
        action={googleAction}
        onSubmit={(e) => {
          if (!desktop) return;
          e.preventDefault();
          // En riktig sidladdning: start är en server-route som sätter en cookie
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.href = "/auth/desktop/start";
        }}
      >
        <input type="hidden" name="next" value={next} />
        <button
          disabled={googlePending}
          className="flex w-full items-center justify-center gap-3 rounded-lg border border-line-strong bg-surface py-2.5 font-medium text-ink transition-colors hover:bg-subtle disabled:cursor-not-allowed disabled:text-disabled-ink"
        >
          <GoogleLogo />
          {googlePending ? tr("Skickar vidare…") : tr("Fortsätt med Google")}
        </button>
      </form>
      <div className="flex items-center gap-3 py-5 text-xs text-muted">
        <span className="h-px flex-1 bg-line" />
        {tr("eller")}
        <span className="h-px flex-1 bg-line" />
      </div>
      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <label className="block">
          <span className="mb-1.5 block text-sm text-ink-2">{tr("E-post")}</span>
          <input name="email" type="email" required autoComplete="email" placeholder={tr("namn@foretag.se")} className={input} />
        </label>
        <label className="block">
          <span className="mb-1.5 flex items-center justify-between text-sm text-ink-2">
            {tr("Lösenord")}
            <Link href="/auth/glomt-losenord" className="font-normal text-muted hover:text-ink hover:underline">
              {tr("Glömt lösenord?")}
            </Link>
          </span>
          <input name="password" type="password" required autoComplete="current-password" className={input} />
        </label>
        {state?.error && <Notice tone="error">{state.error}</Notice>}
        <button aria-busy={pending} disabled={pending} className={`${primary} mt-2`}>
          {pending ? tr("Loggar in…") : tr("Logga in")}
        </button>
      </form>
      {error && (
        <div className="mt-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </div>
  );
}

/** Visas på inloggningssidan när Supabase inte är kopplat (demoläge). */
export function DemoLoginNotice() {
  const locale = useClientLocale();
  return (
    <p className="text-muted">
      {t(locale, "Supabase är inte kopplat än – appen körs i demoläge.")}{" "}
      <Link href="/inbox" className="text-primary underline">{t(locale, "Gå till appen")}</Link>
    </p>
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
