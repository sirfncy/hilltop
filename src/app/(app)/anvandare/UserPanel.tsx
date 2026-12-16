"use client";

import { useState, useTransition } from "react";
import { X } from "lucide-react";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { AvatarUpload } from "@/components/AvatarUpload";
import { Notice } from "@/components/Notice";
import { useLocale, useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { dateLocale } from "@/lib/i18n";
import { clockInTz, formatInTz } from "@/lib/timezone";
import { HIDEABLE_NAV } from "@/lib/navigation";
import { setHiddenNav } from "@/lib/actions/prospects";
import { WORK_ROLE_LABEL } from "@/lib/workTypes";
import type { AppRole, WorkRole } from "@/lib/types";
import type { AdminUser } from "@/lib/settings";

/**
 * En person under Användare: vem det är, och vilka delar av sidomenyn personen ser.
 * Varje reglage sparas direkt. Kunder har en egen, fast meny och får inga reglage.
 */
export function UserPanel({ user, meId, onClose: onCloseProp }: { user: AdminUser; meId: string | null; onClose: () => void }) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = dateLocale(useLocale());
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [hidden, setHidden] = useState<string[]>(user.hidden_nav);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const name = user.full_name ?? user.email ?? "";
  const customer = user.user_type === "kund";
  // Bara det personens roll kan se överhuvudtaget (Statistik är t.ex. bara för admin)
  const items = HIDEABLE_NAV.filter((i) => !i.roles || i.roles.includes(user.role as AppRole));

  function save(next: string[]) {
    const before = hidden;
    setHidden(next);
    setSaved(false);
    startTransition(async () => {
      const res = await setHiddenNav(user.id, next);
      if (res.error) {
        setHidden(before);
        setError(res.error);
      } else {
        setError(null);
        setSaved(true);
      }
    });
  }
  const toggle = (href: string) => save(hidden.includes(href) ? hidden.filter((h) => h !== href) : [...hidden, href]);
  const shownCount = items.filter((i) => !hidden.includes(i.href)).length;

  return (
    <Slideover onClose={onClose} closing={closing} label={name} width={460}>
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <h2 className="font-display text-lg font-medium">{tr("Användare")}</h2>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="flex items-center gap-3">
          <AvatarUpload userId={user.id} name={name} src={user.avatar_url} />
          <div className="min-w-0">
            <p className="truncate font-medium">
              {name}
              {user.id === meId && <span className="font-normal text-muted"> ({tr("du")})</span>}
            </p>
            <p className="truncate text-sm text-muted">{[user.email, user.company].filter(Boolean).join(" · ")}</p>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-subtle px-4 py-3 text-sm">
          <div>
            <dt className="text-xs text-muted">{tr("Typ")}</dt>
            <dd>{customer ? tr("Kund") : tr("Anställd")}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">{tr("Roll")}</dt>
            <dd>{user.role === "admin" ? tr("Admin") : tr("Användare")}</dd>
          </div>
          {user.work_role && (
            <div>
              <dt className="text-xs text-muted">{tr("Arbetsroll")}</dt>
              <dd>{tr(WORK_ROLE_LABEL[user.work_role as WorkRole] ?? user.work_role)}</dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-muted">{tr("Senast aktiv")}</dt>
            <dd>{user.last_sign_in_at ? `${formatInTz(user.last_sign_in_at, tz, { day: "numeric", month: "short" }, locale)} ${clockInTz(user.last_sign_in_at, tz)}` : tr("Aldrig")}</dd>
          </div>
        </dl>

        <section className="mt-8">
          <div className="flex items-baseline gap-2">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted">{tr("Sidomeny")}</h3>
            {!customer && (
              <span className="text-xs text-muted">
                · {tr("{n} av {total} visas", { n: shownCount, total: items.length })}
              </span>
            )}
            {!customer && hidden.length > 0 && (
              <button type="button" onClick={() => save([])} className="ml-auto rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink">
                {tr("Visa alla")}
              </button>
            )}
          </div>

          {customer ? (
            <p className="mt-3 rounded-xl bg-subtle px-4 py-3 text-sm text-ink-2">{tr("Kunder har en egen meny med bara sitt projekt. Där finns inget att välja.")}</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-ink-2">{tr("Välj vad {name} ser i menyn till vänster.", { name: name.split(" ")[0] })}</p>
              <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
                {items.map((item) => {
                  const on = !hidden.includes(item.href);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <label className="flex items-center gap-3 px-4 py-2.5">
                        <Icon size={17} strokeWidth={1.8} className={on ? "text-ink-2" : "text-muted/60"} aria-hidden />
                        <span className={`min-w-0 flex-1 text-sm ${on ? "" : "text-muted"}`}>
                          {tr(item.label)}
                          {item.billing && user.role !== "admin" && <span className="block text-xs text-muted">{tr("Bara för admin och projektledare")}</span>}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={tr("Visa {page}", { page: tr(item.label) })}
                          onClick={() => toggle(item.href)}
                          className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-line-strong"}`}
                        >
                          <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
                        </button>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-xs text-muted">
                {pending ? tr("Sparar…") : saved ? tr("Sparat. Ändringen syns nästa gång personen laddar en sida.") : tr("Användare och Inställningar går inte att dölja.")}
              </p>
            </>
          )}
          {error && <Notice tone="error" className="mt-3">{error}</Notice>}
        </section>
      </div>
    </Slideover>
  );
}
