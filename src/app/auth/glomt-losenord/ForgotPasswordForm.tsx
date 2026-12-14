"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Notice } from "@/components/Notice";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";
import { requestPasswordReset } from "./actions";

/** Glömt lösenord: skriv e-post, få en länk för att välja ett nytt. */
export function ForgotPasswordForm() {
  const locale = useClientLocale();
  const tr = (text: string) => t(locale, text);
  const [state, action, pending] = useActionState(requestPasswordReset, null);

  const input =
    "w-full rounded-lg border border-line bg-surface px-3 py-2.5 outline-none transition-colors placeholder:text-disabled-ink focus:border-primary";
  const primary =
    "w-full rounded-lg bg-primary py-2.5 font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";

  if (state?.ok) {
    return (
      <div className="space-y-4">
        <Notice tone="success">
          {tr("Om adressen finns hos oss har vi skickat ett mejl med en länk för att välja ett nytt lösenord.")}
        </Notice>
        <Link href="/login" className="block text-center text-sm text-primary hover:underline">
          {tr("Till inloggningen")}
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-ink">{tr("Glömt lösenord?")}</h2>
        <p className="mt-1 text-sm text-muted">{tr("Skriv din e-postadress, så skickar vi en länk för att välja ett nytt lösenord.")}</p>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-sm text-ink-2">{tr("E-post")}</span>
        <input name="email" type="email" required autoComplete="email" placeholder={tr("namn@foretag.se")} className={input} />
      </label>
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <button aria-busy={pending} disabled={pending} className={`${primary} mt-2`}>
        {pending ? tr("Skickar…") : tr("Skicka länk")}
      </button>
      <Link href="/login" className="block text-center text-sm text-ink-2 hover:text-ink">
        {tr("Till inloggningen")}
      </Link>
    </form>
  );
}

/** Visas när Supabase inte är kopplat (demoläge). */
export function DemoForgotPasswordNotice() {
  const locale = useClientLocale();
  return (
    <p className="text-muted">
      {t(locale, "Supabase är inte kopplat än – appen körs i demoläge.")}{" "}
      <Link href="/login" className="text-primary underline">{t(locale, "Till inloggningen")}</Link>
    </p>
  );
}
