"use client";

import { useActionState, useEffect, useState } from "react";
import { Check, Circle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { PASSWORD_RULES } from "@/lib/password";
import { Notice } from "@/components/Notice";
import { useClientLocale } from "@/lib/clientLocale";
import { t } from "@/lib/i18n";
import { setPassword } from "./actions";

/**
 * Inbjudningslänken från Supabase landar här med inloggningen i adressfältet (#access_token=…).
 * Vi sparar den som session och låter personen välja lösenord. Servern kontrollerar reglerna igen.
 */
export function PasswordForm() {
  const [state, action, pending] = useActionState(setPassword, null);
  const locale = useClientLocale();
  const tr = (text: string) => t(locale, text);
  const [ready, setReady] = useState<"loading" | "ok" | "expired">("loading");
  const [recovery, setRecovery] = useState(false);
  const [password, setPw] = useState("");
  const [confirm, setConfirm] = useState("");

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const query = new URLSearchParams(window.location.search);
      const token_hash = query.get("token_hash");
      const hashType = new URLSearchParams(window.location.hash.slice(1)).get("type");
      // "invite" (ny användare) eller "recovery" (glömt lösenord) – samma sida för båda
      const type = (query.get("type") ?? hashType) === "recovery" ? "recovery" : "invite";
      setRecovery(type === "recovery");
      if (token_hash) {
        // Länk från mejlet: lös in den först här, så mejlskannrar inte förbrukar den
        const { error } = await supabase.auth.verifyOtp({ type, token_hash });
        history.replaceState(null, "", window.location.pathname);
        setReady(error ? "expired" : "ok");
        return;
      }
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const access_token = hash.get("access_token");
      const refresh_token = hash.get("refresh_token");
      if (access_token && refresh_token) {
        const { error } = await supabase.auth.setSession({ access_token, refresh_token });
        history.replaceState(null, "", window.location.pathname); // ta bort tokens ur adressen
        setReady(error ? "expired" : "ok");
        return;
      }
      const { data } = await supabase.auth.getUser();
      setReady(data.user ? "ok" : "expired");
    })();
  }, []);

  const results = PASSWORD_RULES.map((r) => ({ ...r, ok: r.test(password) }));
  const allOk = results.every((r) => r.ok) && password === confirm;

  const input =
    "w-full rounded-lg border border-line bg-surface px-3 py-2.5 outline-none transition-colors placeholder:text-disabled-ink focus:border-primary";
  const primary =
    "w-full rounded-lg bg-primary py-2.5 font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";

  if (ready === "loading") return <p className="text-muted">{tr("Ett ögonblick…")}</p>;
  if (ready === "expired")
    return (
      <Notice tone="error">
        {tr(
          recovery
            ? "Länken har gått ut eller redan använts. Begär en ny länk via Glömt lösenord på inloggningssidan."
            : "Länken har gått ut eller redan använts. Be en admin skicka en ny inbjudan.",
        )}
      </Notice>
    );

  return (
    <form action={action} className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-ink">{tr(recovery ? "Välj ett nytt lösenord" : "Välj ett lösenord")}</h2>
        <p className="mt-1 text-sm text-muted">{tr("Det här använder du när du loggar in med e-post.")}</p>
      </div>
      <label className="block">
        <span className="mb-1.5 block text-sm text-ink-2">{tr("Lösenord")}</span>
        <input
          name="password"
          type="password"
          required
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPw(e.target.value)}
          className={input}
        />
      </label>
      <ul className="space-y-1 text-sm" aria-label={tr("Krav på lösenordet")}>
        {results.map((r) => (
          <li key={r.id} className={`flex items-center gap-2 ${r.ok ? "text-ink" : "text-muted"}`}>
            {r.ok ? <Check size={14} className="text-primary" aria-hidden /> : <Circle size={14} aria-hidden />}
            {tr(r.label)}
            <span className="sr-only">{r.ok ? ` – ${tr("uppfyllt")}` : ` – ${tr("saknas")}`}</span>
          </li>
        ))}
      </ul>
      <label className="block">
        <span className="mb-1.5 block text-sm text-ink-2">{tr("Upprepa lösenordet")}</span>
        <input
          name="confirm"
          type="password"
          required
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={input}
        />
        {confirm && password !== confirm && <span className="mt-1.5 block text-sm text-muted">{tr("Lösenorden är inte likadana än.")}</span>}
      </label>
      {state?.error && <Notice tone="error">{state.error}</Notice>}
      <button aria-busy={pending} disabled={pending || !allOk} className={`${primary} mt-2`}>
        {pending ? tr("Sparar…") : tr("Spara lösenord")}
      </button>
    </form>
  );
}

/** Visas när Supabase inte är kopplat (demoläge). */
export function DemoPasswordNotice() {
  const locale = useClientLocale();
  return <p className="text-muted">{t(locale, "Supabase är inte kopplat än – appen körs i demoläge.")}</p>;
}
