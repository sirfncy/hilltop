"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Avatar } from "@/components/AssigneeMenu";
import { setMyBirthday, setMyName } from "@/lib/actions/users";
import { Notice } from "@/components/Notice";
import { t, type Locale } from "@/lib/i18n";

/** Min profil: profilbild och namn. */
export function ProfileSettings({
  userId,
  name,
  avatarUrl,
  birthday,
  demo,
  locale = "sv",
}: {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  birthday: { month: number; day: number } | null;
  demo: boolean;
  locale?: Locale;
}) {
  const [value, setValue] = useState(name ?? "");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [month, setMonth] = useState(birthday ? String(birthday.month) : "");
  const [day, setDay] = useState(birthday ? String(birthday.day) : "");
  const [bSaved, setBSaved] = useState(false);
  const [bError, setBError] = useState<string | null>(null);
  const [bPending, bStart] = useTransition();
  const bChanged = month !== (birthday ? String(birthday.month) : "") || day !== (birthday ? String(birthday.day) : "");
  const bReady = (month !== "" && day !== "") || (month === "" && day === "");
  const monthNames = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 1)).toLocaleDateString(locale === "en" ? "en-GB" : "sv-SE", { month: "long", timeZone: "UTC" }));
  const saveBirthday = (e: React.FormEvent) => {
    e.preventDefault();
    setBError(null);
    bStart(async () => {
      const res = await setMyBirthday(month ? Number(month) : null, day ? Number(day) : null);
      if (res.error) return setBError(t(locale, res.error));
      setBSaved(true);
      setTimeout(() => setBSaved(false), 2000);
    });
  };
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

      <h2 className="mt-10 text-xs font-medium uppercase tracking-wider text-muted">{t(locale, "Min födelsedag")}</h2>
      <form onSubmit={saveBirthday} className="mt-4 flex flex-wrap items-center gap-3">
        <select
          value={day}
          onChange={(e) => setDay(e.target.value)}
          aria-label={t(locale, "Dag")}
          className="rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary"
        >
          <option value="">{t(locale, "Dag")}</option>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i + 1} value={i + 1}>{i + 1}</option>
          ))}
        </select>
        <select
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          aria-label={t(locale, "Månad")}
          className="rounded-lg border border-line bg-surface px-3 py-2 capitalize outline-none focus:border-primary"
        >
          <option value="">{t(locale, "Månad")}</option>
          {monthNames.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </select>
        <button
          type="submit"
          aria-busy={bPending}
          disabled={!bChanged || !bReady || bPending}
          className="rounded-lg bg-primary px-4 py-2 font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {bPending ? t(locale, "Sparar…") : t(locale, "Spara")}
        </button>
        {bSaved && (
          <span role="status" className="inline-flex items-center gap-1 text-sm text-ink-2">
            <Check size={14} className="text-primary" /> {t(locale, "Sparat")}
          </span>
        )}
      </form>
      <p className="mt-2 max-w-md text-sm text-muted">{t(locale, "Dina kollegor får en notis i Inbox på din födelsedag. Året visas aldrig.")}</p>
      {bError && (
        <Notice tone="error" className="mt-2">{bError}</Notice>
      )}
    </section>
  );
}
