"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Avatar } from "@/components/AssigneeMenu";
import { setMyName } from "@/lib/actions/users";
import { Notice } from "@/components/Notice";
import { t, type Locale } from "@/lib/i18n";

/** Min profil: profilbild och namn. */
export function ProfileSettings({
  userId,
  name,
  avatarUrl,
  demo,
  locale = "sv",
}: {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  demo: boolean;
  locale?: Locale;
}) {
  const [value, setValue] = useState(name ?? "");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = value.trim() !== (name ?? "").trim() && value.trim() !== "";

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await setMyName(value);
      if (res.error) return setError(res.error);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  return (
    <section>
      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{t(locale, "Profilbild")}</h2>
      <div className="mb-10 mt-4 flex items-center gap-5">
        {demo ? (
          <span className="grid size-24 place-items-center rounded-full ring-1 ring-ink/10 [&>*]:!size-full [&>*]:!text-2xl">
            <Avatar name={name ?? "?"} src={avatarUrl} size="md" />
          </span>
        ) : (
          <AvatarUpload userId={userId} name={name} src={avatarUrl} size="xl" />
        )}
        <p className="max-w-xs text-sm text-muted">
          {t(locale, demo ? "I demoläget går det inte att byta bild." : "Klicka på bilden för att välja en ny. JPG eller PNG, högst 5 MB.")}
        </p>
      </div>

      <h2 className="text-xs font-medium uppercase tracking-wider text-muted">{t(locale, "Namn")}</h2>
      <form onSubmit={save} className="mt-4 flex flex-wrap items-start gap-3">
        <label className="sr-only" htmlFor="profile-name">
          Namn
        </label>
        <input
          id="profile-name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={120}
          autoComplete="name"
          className="w-full max-w-sm rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary"
        />
        <button
          type="submit"
          aria-busy={pending}
          disabled={!changed || pending}
          className="rounded-lg bg-primary px-4 py-2 font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {pending ? t(locale, "Sparar…") : t(locale, "Spara")}
        </button>
        {saved && (
          <span role="status" className="inline-flex items-center gap-1 self-center text-sm text-ink-2">
            <Check size={14} className="text-primary" /> {t(locale, "Sparat")}
          </span>
        )}
      </form>
      {error && (
        <Notice tone="error" className="mt-2">{error}</Notice>
      )}
    </section>
  );
}
