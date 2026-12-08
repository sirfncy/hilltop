"use client";

import { useT } from "@/components/LocaleProvider";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useState, useTransition } from "react";
import { UserPlus, X } from "lucide-react";
import { inviteUser } from "@/lib/actions/users";
import { Notice } from "@/components/Notice";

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
        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover"
      >
        <UserPlus size={15} />
        {tr("Bjud in")}
      </button>
      {open && <InvitePanel canInvite={canInvite} projects={projects} onClose={() => setOpen(false)} />}
    </>
  );
}

function InvitePanel({ canInvite, projects, onClose: onCloseProp }: { canInvite: boolean; projects: { id: string; name: string }[]; onClose: () => void }) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [userType, setUserType] = useState<"anstalld" | "kund">("anstalld");
  const [role, setRole] = useState<"medarbetare" | "admin">("medarbetare");
  const [projectId, setProjectId] = useState("");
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
          const res = await inviteUser({ email, fullName: name, company, userType, role, projectId: userType === "kund" ? projectId : undefined });
          if (res.error) return setError(res.error);
          setError(null);
          setSent(email.trim());
          setName("");
          setEmail("");
          setCompany("");
          setUserType("anstalld");
          setRole("medarbetare");
          setProjectId("");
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
          <div role="radiogroup" className="mt-1 grid grid-cols-2 gap-2">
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
          <label className="block text-xs text-ink-2">
            {tr("Projekt")}
            <select required value={projectId} onChange={(e) => setProjectId(e.target.value)} className={field}>
              <option value="">{tr("Välj projekt")}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <span className="mt-1 block text-muted">{tr("Kunden ser bara det här projektet och kan inte flyttas till ett annat.")}</span>
          </label>
        ) : (
        <fieldset>
          <legend className="text-xs text-ink-2">{tr("Roll")}</legend>
          <div role="radiogroup" className="mt-1 grid grid-cols-2 gap-2">
            {(
              [
                { value: "medarbetare", label: tr("Användare") },
                { value: "admin", label: tr("Admin") },
              ] as const
            ).map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={role === o.value}
                onClick={() => setRole(o.value)}
                className={`rounded-lg border px-3 py-2 text-left text-sm ${role === o.value ? "border-primary bg-primary-soft font-medium" : "border-line hover:border-line-strong"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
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
