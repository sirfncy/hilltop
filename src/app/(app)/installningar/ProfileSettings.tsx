"use client";

import { safeAction } from "@/lib/safeAction";
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Avatar } from "@/components/AssigneeMenu";
import { setMyBirthday, setMyName, setMyWorkRole } from "@/lib/actions/users";
import { Notice } from "@/components/Notice";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import { WORK_ROLE_LABEL, WORK_ROLES } from "@/lib/workTypes";
import type { WorkRole } from "@/lib/types";

/** Min profil: profilbild, namn och – för anställda – arbetsroll. */
export function ProfileSettings({
  userId,
  name,
  avatarUrl,
  birthday,
  workRole,
  demo,
  locale = "sv",
}: {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  birthday: { month: number; day: number } | null;
  /** null = kund, som inte har någon arbetsroll */
  workRole: WorkRole | null;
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
  const [role, setRole] = useState<WorkRole>(workRole ?? WORK_ROLES[0]);
  const [rSaved, setRSaved] = useState(false);
  const [rPending, rStart] = useTransition();
  const [rError, setRError] = useState<string | null>(null);
  const saveWorkRole = (next: WorkRole) => {
    const before = role;
    setRole(next);
    setRError(null);
    rStart(async () => {
      const res = await safeAction(setMyWorkRole(next));
      if (res.error) {
        setRole(before);
        return setRError(t(locale, res.error));
      }
      setRSaved(true);
      setTimeout(() => setRSaved(false), 2000);
    });
  };
  const bChanged = month !== (birthday ? String(birthday.month) : "") || day !== (birthday ? String(birthday.day) : "");
  const bReady = (month !== "" && day !== "") || (month === "" && day === "");
  const monthNames = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 1)).toLocaleDateString(dateLocale(locale), { month: "long", timeZone: "UTC" }));
  const saveBirthday = (e: React.FormEvent) => {
    e.preventDefault();
    setBError(null);
    bStart(async () => {
      const res = await safeAction(setMyBirthday(month ? Number(month) : null, day ? Number(day) : null));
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
      const res = await safeAction(setMyName(value));
      if (res.error) return setError(res.error);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  return (
    <section>
      <h2 className="text-sm font-medium text-ink">{t(locale, "Profilbild")}</h2>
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

      <h2 className="text-sm font-medium text-ink">{t(locale, "Namn")}</h2>
      <form onSubmit={save} className="mt-4 flex flex-wrap items-start gap-3">
        <label className="sr-only" htmlFor="profile-name">
          {t(locale, "Namn")}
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
          className="rounded-lg bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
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

      <h2 className="mt-10 text-sm font-medium text-ink">{t(locale, "Min födelsedag")}</h2>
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
          className="rounded-lg bg-primary px-4 py-2 font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {bPending ? t(locale, "Sparar…") : t(locale, "Spara")}
        </button>
        {bSaved && (
          <span role="status" className="inline-flex items-center gap-1 text-sm text-ink-2">
            <Check size={14} className="text-primary" /> {t(locale, "Sparat")}
          </span>
        )}
      </form>
      {bError && (
        <Notice tone="error" className="mt-2">{bError}</Notice>
      )}

      {workRole !== null && (
        <>
          <h2 className="mt-10 text-sm font-medium text-ink">{t(locale, "Arbetsroll")}</h2>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <select
              value={role}
              onChange={(e) => saveWorkRole(e.target.value as WorkRole)}
              aria-label={t(locale, "Arbetsroll")}
              disabled={rPending}
              className="rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-primary disabled:cursor-not-allowed disabled:text-disabled-ink"
            >
              {WORK_ROLES.map((r) => (
                <option key={r} value={r}>{t(locale, WORK_ROLE_LABEL[r])}</option>
              ))}
            </select>
            {rSaved && (
              <span role="status" className="inline-flex items-center gap-1 text-sm text-ink-2">
                <Check size={14} className="text-primary" /> {t(locale, "Sparat")}
              </span>
            )}
          </div>
          {rError && (
            <Notice tone="error" className="mt-2">{rError}</Notice>
          )}
        </>
      )}
    </section>
  );
}
