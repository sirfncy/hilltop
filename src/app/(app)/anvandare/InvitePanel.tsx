"use client";

import { onRadioGroupKeyDown, useRadioGroup } from "@/lib/hooks/useRadioGroup";
import { useT } from "@/components/LocaleProvider";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useState, useTransition, useRef } from "react";
import { UserPlus, X } from "lucide-react";
import { inviteUser } from "@/lib/actions/users";
import { Notice } from "@/components/Notice";
import { WORK_ROLE_LABEL, WORK_ROLES } from "@/lib/workTypes";
import type { AppRole, WorkRole } from "@/lib/types";
import { HIDEABLE_NAV } from "@/lib/navigation";
import { safeAction } from "@/lib/safeAction";

const field = "mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary";

/** Knappen "Bjud in" uppe till höger. Öppnar en sidopanel med allt som behövs för inbjudan. */
export function InviteButton({ canInvite, projects }: { canInvite: boolean; projects: { id: string; name: string }[] }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-[34px] items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary hover:bg-primary-hover"
      >
        <UserPlus size={15} />
        {tr("Bjud in")}
      </button>
      {open && <InvitePanel canInvite={canInvite} projects={projects} onClose={() => setOpen(false)} />}
    </>
  );
}

function InvitePanel({ canInvite, projects, onClose: onCloseProp }: { canInvite: boolean; projects: { id: string; name: string }[]; onClose: () => void }) {
  const radios = useRef<HTMLDivElement>(null);
  useRadioGroup(radios);
  const radios2 = useRef<HTMLDivElement>(null);
  useRadioGroup(radios2);
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [userType, setUserType] = useState<"anstalld" | "kund">("anstalld");
  const [role, setRole] = useState<"medarbetare" | "admin">("medarbetare");
  const [workRole, setWorkRole] = useState<WorkRole>("backend");
  const [projectId, setProjectId] = useState("");
  // Menyval som den nya personen inte ska se (allt syns från början)
  const [hiddenNav, setHiddenNav] = useState<string[]>([]);
  const navItems = HIDEABLE_NAV.filter((i) => !i.roles || i.roles.includes(role as AppRole));
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const complete = Boolean(name.trim() && email.trim() && company.trim() && (userType !== "kund" || projectId));

  return (
    <Slideover onClose={onClose} closing={closing} label={tr("Bjud in användare")} width={420}>
    <div className="flex items-center justify-between border-b border-line px-6 py-4">
      <h2 className="font-display text-lg font-medium">{tr("Bjud in användare")}</h2>
      <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
        <X size={18} />
      </button>
    </div>

    <form
      className="flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const res = await safeAction(inviteUser({
            email,
            fullName: name,
            company,
            userType,
            role,
            projectId: userType === "kund" ? projectId : undefined,
            workRole: userType === "anstalld" ? workRole : undefined,
            hiddenNav: userType === "anstalld" ? hiddenNav.filter((h) => navItems.some((i) => i.href === h)) : undefined,
          }));
          if (res.error) return setError(res.error);
          setError(null);
          setSent(email.trim());
          setName("");
          setEmail("");
          setCompany("");
          setUserType("anstalld");
          setRole("medarbetare");
          setWorkRole("backend");
          setProjectId("");
          setHiddenNav([]);
        });
      }}
    >
      <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {sent && (
          <Notice tone="success">{tr("Inbjudan skickad till {email}. Du kan bjuda in fler.", { email: sent })}</Notice>
        )}
        <label className="block text-xs text-ink-2">
          {tr("Namn")}
          <input autoFocus required value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Förnamn Efternamn")} className={field} />
        </label>
        <label className="block text-xs text-ink-2">
          {tr("E-post")}
          <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr("namn@foretag.se")} className={field} />
        </label>
        <label className="block text-xs text-ink-2">
          {tr("Företag")}
          <input required value={company} onChange={(e) => setCompany(e.target.value)} placeholder={tr("Företagets namn")} className={field} />
        </label>
        <fieldset>
          <legend className="text-xs text-ink-2">{tr("Typ")}</legend>
          <div ref={radios} onKeyDown={onRadioGroupKeyDown} role="radiogroup" className="mt-1 grid grid-cols-2 gap-2">
            {(
              [
                { value: "anstalld", label: tr("Anställd") },
                { value: "kund", label: tr("Kund") },
              ] as const
            ).map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={userType === o.value}
                onClick={() => setUserType(o.value)}
                className={`rounded-lg border px-3 py-2 text-left text-sm ${userType === o.value ? "border-primary bg-primary-soft font-medium" : "border-line hover:border-line-strong"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </fieldset>
        {userType === "kund" ? (
          <>
          <label className="block text-xs text-ink-2">
            {tr("Kund")}
            <select required value={projectId} onChange={(e) => setProjectId(e.target.value)} className={field}>
              <option value="">{tr("Välj projekt")}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          <p className="rounded-lg bg-subtle px-3 py-2 text-xs text-ink-2">
            {tr("Kund kan {desc}", { desc: tr("se och arbeta med bara det här projektet – inget annat i Hilltop.") })}
          </p>
          </>
        ) : (
        <fieldset>
          <legend className="text-xs text-ink-2">{tr("Roll")}</legend>
          <div ref={radios2} onKeyDown={onRadioGroupKeyDown} role="radiogroup" className="mt-1 grid gap-2">
            {(
              [
                { value: "medarbetare", label: tr("Användare"), desc: tr("registrera tid, se och arbeta med de projekt de är med i – men inte hantera användare, inställningar eller fakturering.") },
                { value: "admin", label: tr("Admin"), desc: tr("göra allt: hantera användare, projekt, inställningar och fakturering.") },
              ] as const
            ).map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={role === o.value}
                onClick={() => setRole(o.value)}
                className={`rounded-lg border px-3 py-2 text-left text-sm ${role === o.value ? "border-primary bg-primary-soft" : "border-line hover:border-line-strong"}`}
              >
                <span className="block font-medium">{o.label}</span>
                <span className="mt-0.5 block text-xs font-normal text-muted">{tr("Kan {desc}", { desc: o.desc })}</span>
              </button>
            ))}
          </div>
        </fieldset>
        )}
        {userType === "anstalld" && (
          <label className="block text-xs text-ink-2">
            {tr("Arbetsroll")}
            <select required value={workRole} onChange={(e) => setWorkRole(e.target.value as typeof workRole)} className={field}>
              {WORK_ROLES.map((r) => (
                <option key={r} value={r}>{tr(WORK_ROLE_LABEL[r])}</option>
              ))}
            </select>
          </label>
        )}
        {userType === "anstalld" && (
          <fieldset>
            <legend className="text-xs text-ink-2">{tr("Vad ska personen se?")}</legend>
            <ul className="mt-1 divide-y divide-line rounded-lg border border-line">
              {navItems.map((item) => {
                const on = !hiddenNav.includes(item.href);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                      <Icon size={16} strokeWidth={1.8} className={on ? "text-ink-2" : "text-muted/60"} aria-hidden />
                      <span className={`min-w-0 flex-1 text-sm ${on ? "" : "text-muted"}`}>
                        {tr(item.label)}
                        {item.billing && role !== "admin" && <span className="block text-xs text-muted">{tr("Bara för admin och projektledare")}</span>}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={on}
                        aria-label={tr("Visa {page}", { page: tr(item.label) })}
                        onClick={() => setHiddenNav((h) => (on ? [...h, item.href] : h.filter((x) => x !== item.href)))}
                        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-line-strong"}`}
                      >
                        <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
                      </button>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1.5 text-xs text-muted">{tr("Kan ändras senare under Användare.")}</p>
          </fieldset>
        )}
        {!canInvite && <p className="text-xs text-muted">{tr("Inbjudningar kräver SUPABASE_SECRET_KEY i .env.local.")}</p>}
        {error && (
          <Notice tone="error">{error}</Notice>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-line px-6 py-4">
        <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
          {tr("Stäng")}
        </button>
        <button
          aria-busy={pending}
          type="submit"
          disabled={!complete || pending || !canInvite}
          className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {pending ? tr("Skickar…") : tr("Skicka inbjudan")}
        </button>
      </div>
    </form>
    </Slideover>
  );
}
