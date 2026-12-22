"use client";

import { onRadioGroupKeyDown, useRadioGroup } from "@/lib/hooks/useRadioGroup";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Check, CornerDownRight, ExternalLink, Globe, Link2, Mail, Pencil, Phone, Plus, Trash2, X } from "lucide-react";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { AssigneeMenu, Avatar } from "@/components/AssigneeMenu";
import { HistoryLine } from "@/components/TaskHistory";
import { PanelSkeleton } from "@/components/Skeletons";
import { Notice } from "@/components/Notice";
import { useLocale, useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { dateLocale } from "@/lib/i18n";
import { formatInTz } from "@/lib/timezone";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { activitiesAhead } from "@/lib/ahead";
import { read } from "@/lib/read";
import { addActivity, convertProspect, deleteActivity, deleteContact, deleteProspect, saveContact } from "@/lib/actions/prospects";
import {
  ACTIVITY_KINDS,
  KIND_OF,
  STATUS_FOR_KIND,
  STATUS_OF,
  hrefOf,
  isProspectStatus,
  stageIndex,
  suggestCode,
  type ActivityKind,
  type Prospect,
  type ProspectActivity,
  type ProspectContact,
  type ProspectPatch,
  type ProspectStatus,
} from "@/lib/prospects";
import type { Person } from "@/lib/types";
import { StatusPicker, useDayLabel } from "./ProspectBits";
import { safeAction } from "@/lib/safeAction";
import { useConfirmClick } from "@/lib/hooks/useConfirmClick";

const field = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-primary";

/**
 * Ett prospekt i en sidopanel, som ett ärende: till vänster namn, nästa steg, kontakter och aktivitetsloggen;
 * till höger status, ansvarig, värde och knappen som gör prospektet till kund.
 */
export function ProspectPanel({
  prospect: p,
  people,
  meId,
  isAdmin,
  today,
  startConverting,
  onPatch: onPatchProp,
  onStatus,
  onLocal,
  onDeleted,
  onClose: onCloseProp,
}: {
  prospect: Prospect;
  people: Person[];
  meId: string | null;
  isAdmin: boolean;
  today: string;
  /** Öppna med "Gör till kund" framme (efter att kortet dragits till Vunnen) */
  startConverting: boolean;
  /** Svarar med felmeddelandet om det inte gick (prospektet är då återställt) */
  onPatch: (change: ProspectPatch) => Promise<string | undefined>;
  /** Byter status; klart när flytten är sparad. Svarar som onPatch */
  onStatus: (status: ProspectStatus) => Promise<string | undefined>;
  /** Uppdaterar kortet på tavlan utan att spara (det är redan sparat) */
  onLocal: (change: Partial<Prospect>) => void;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  const [activities, setActivities] = useState<ProspectActivity[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Visas i panelen: tavlans eget felmeddelande ligger bakom den
  const [error, setError] = useState<string | null>(null);
  const demo = !isSupabaseConfigured;

  const onPatch = async (change: ProspectPatch) => {
    const failed = await onPatchProp(change);
    setError(failed ?? null);
    return failed;
  };

  async function reload() {
    const res = await read("loadActivities", p.id).catch(() => null);
    if (res?.activities) setActivities(res.activities);
    else setLoadFailed(true);
  }
  useEffect(() => {
    let live = true;
    (activitiesAhead.take(p.id) ?? read("loadActivities", p.id))
      .then((res) => {
        if (!live) return;
        if (res.activities) setActivities(res.activities);
        else setLoadFailed(true);
      })
      .catch(() => live && setLoadFailed(true));
    return () => {
      live = false;
    };
  }, [p.id]);

  /** Demoläge: inget sparas, så loggraden läggs till här i stället för att läsas om */
  const localLine = (a: Omit<ProspectActivity, "id" | "author_id" | "author_name" | "created_at">) =>
    setActivities((cur) => [
      ...(cur ?? []),
      { ...a, id: crypto.randomUUID(), author_id: meId, author_name: people.find((x) => x.id === meId)?.full_name ?? tr("Du"), created_at: new Date().toISOString() },
    ]);

  async function changeStatus(status: ProspectStatus) {
    const from = p.status;
    const failed = await onStatus(status);
    setError(failed ?? null);
    if (failed) return;
    if (demo) localLine({ kind: "status", body: "", old_value: from, new_value: status });
    else await reload();
  }

  return (
    <Slideover onClose={onClose} closing={closing} label={p.name} width={960}>
      <header className="flex items-center gap-2 border-b border-line px-4 py-3 sm:px-6">
        <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[11px] font-medium text-primary">{tr("Prospekt")}</span>
        <span className="truncate text-xs text-muted">{p.created_by_name ? tr("Tillagt av {name}", { name: p.created_by_name }) : null}</span>
        <CopyLink id={p.id} />
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </header>
      {error && (
        <Notice tone="error" className="mx-4 mt-3 sm:mx-6">
          {error}
        </Notice>
      )}

      <div className="flex max-h-full min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        {/* Vänster: namn, nästa steg, kontakter, beskrivning och aktivitet */}
        <div className="min-w-0 px-4 py-5 sm:px-6 md:flex-1 md:overflow-y-auto md:border-r md:border-line">
          <EditableName key={p.id} value={p.name} onSave={(name) => onPatch({ name })} />

          <NextStep prospect={p} today={today} onPatch={onPatch} />

          <Contacts prospect={p} onLocal={onLocal} />

          <section className="mt-8">
            <h3 className="text-sm font-medium text-ink">{tr("Beskrivning")}</h3>
            <AutoText
              key={`d-${p.id}`}
              value={p.description ?? ""}
              label={tr("Beskrivning")}
              placeholder={tr("Beskrivning…")}
              onSave={(description) => onPatch({ description })}
              className="mt-2 min-h-16 w-full resize-none rounded-lg border border-transparent px-3 py-2 text-sm leading-relaxed text-ink-2 outline-none hover:border-line focus:border-primary"
            />
          </section>

          <section className="mt-8">
            <h3 className="text-sm font-medium text-ink">{tr("Aktivitet")}</h3>
            <Composer
              onSave={async (kind, body) => {
                const res = await safeAction(addActivity(p.id, kind, body));
                if (res.error) return res.error;
                onLocal({ last_activity_at: new Date().toISOString() });
                if (demo) localLine({ kind, body: body.trim(), old_value: null, new_value: null });
                // Ett möte eller en offert flyttar fram prospektet – aldrig bakåt, och inte om det redan är avgjort
                const next = STATUS_FOR_KIND[kind];
                if (next && stageIndex(next) > stageIndex(p.status) && p.status !== "vunnen" && p.status !== "forlorad") await changeStatus(next);
                else if (!demo) await reload();
              }}
            />
            {loadFailed ? (
              <p className="mt-4 text-sm text-muted">{tr("Aktiviteten kunde inte hämtas. Stäng panelen och försök igen.")}</p>
            ) : !activities ? (
              <div className="mt-4"><PanelSkeleton /></div>
            ) : (
              <Timeline
                prospect={p}
                activities={activities}
                meId={meId}
                isAdmin={isAdmin}
                onDelete={async (id) => {
                  const before = activities;
                  setActivities((cur) => cur?.filter((a) => a.id !== id) ?? null);
                  const res = await safeAction(deleteActivity(id));
                  setError(res.error ?? null);
                  if (res.error) setActivities(before);
                }}
              />
            )}
          </section>
        </div>

        {/* Höger: läget och fälten */}
        <div className="shrink-0 border-t border-line px-4 py-5 sm:px-5 md:w-[300px] md:overflow-y-auto md:border-t-0">
          <Convert
            prospect={p}
            isAdmin={isAdmin}
            startOpen={startConverting}
            onConverted={async (projectId, projectName) => {
              onLocal({ project_id: projectId, project_name: projectName, status: "vunnen" });
              await reload();
            }}
          />

          <div className="space-y-5 text-sm">
            <Field label={tr("Status")}>
              <StatusPicker value={p.status} onChange={changeStatus} />
            </Field>
            <Field label={tr("Ansvarig")}>
              <AssigneeMenu people={people} value={p.owner_id} onChange={(owner_id) => onPatch({ owner_id })} showName />
            </Field>
            <Field label={tr("Värde")} htmlFor="prospect-value">
              <ValueInput key={`v-${p.value}`} value={p.value} onSave={(value) => onPatch({ value })} />
            </Field>
            <Field label={tr("Webbplats")} htmlFor="prospect-web">
              <WebsiteInput key={`w-${p.website}`} value={p.website} onSave={(website) => onPatch({ website })} />
            </Field>
            <Field label={tr("Tillagt")}>
              <CreatedAt prospect={p} />
            </Field>
          </div>

          <DeleteProspect id={p.id} onDeleted={onDeleted} />
        </div>
      </div>
    </Slideover>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div>
      {htmlFor ? (
        <label htmlFor={htmlFor} className="mb-1 block text-xs text-muted">
          {label}
        </label>
      ) : (
        <div className="mb-1 text-xs text-muted">{label}</div>
      )}
      <div className="flex min-h-9 flex-col items-start justify-center">{children}</div>
    </div>
  );
}

function CopyLink({ id }: { id: string }) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(`${window.location.origin}/prospekt?prospekt=${id}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      aria-label={tr("Kopiera länk")}
      title={tr("Kopiera länk")}
      className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
    >
      {copied ? <Check size={16} className="text-primary" /> : <Link2 size={16} />}
    </button>
  );
}

function EditableName({ value, onSave }: { value: string; onSave: (v: string) => Promise<unknown> }) {
  const tr = useT();
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  // Ändrat av någon annan medan panelen är öppen: visa det nya (annars sparas din gamla kopia över)
  const [seen, setSeen] = useState(value);
  if (seen !== value && !editing) {
    setSeen(value);
    setText(value);
  }
  return (
    <textarea
      value={text}
      rows={1}
      aria-label={tr("Företagets namn")}
      onFocus={() => setEditing(true)}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setEditing(false);
        const t = text.trim();
        if (!t) return setText(value);
        if (t !== value) onSave(t);
      }}
      className="field-sizing-content w-full resize-none rounded-md font-display text-xl font-medium leading-snug outline-none hover:bg-subtle focus:bg-subtle"
    />
  );
}

/** Textfält som växer med innehållet och sparar när man lämnar det. */
function AutoText({
  value,
  onSave,
  label,
  placeholder,
  className,
  singleLine = false,
}: {
  value: string;
  /** Svarar med felmeddelandet om det inte gick */
  onSave: (v: string | null) => Promise<string | undefined>;
  label: string;
  placeholder: string;
  className: string;
  singleLine?: boolean;
}) {
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  // Samma som för namnet: en kollegas ändring visas så länge du inte skriver
  const [seen, setSeen] = useState(value);
  if (seen !== value && !editing) {
    setSeen(value);
    setText(value);
  }
  return (
    <textarea
      value={text}
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      onFocus={() => setEditing(true)}
      onChange={(e) => setText(singleLine ? e.target.value.replace(/\n/g, " ") : e.target.value)}
      onKeyDown={(e) => {
        if (singleLine && e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={async () => {
        setEditing(false);
        const t = text.trim();
        if (t === value.trim()) return;
        // Gick det inte att spara läggs texten tillbaka, så att den inte behöver skrivas om
        if (await onSave(t || null)) setText((cur) => (cur === value ? text : cur));
      }}
      className={`field-sizing-content placeholder:text-muted ${className}`}
    />
  );
}

/** Nästa steg och när: det viktigaste i ett prospekt, så det ligger högst upp. */
function NextStep({ prospect: p, today, onPatch }: { prospect: Prospect; today: string; onPatch: (c: ProspectPatch) => Promise<string | undefined> }) {
  const tr = useT();
  const label = useDayLabel();
  const overdue = p.follow_up_on != null && p.follow_up_on < today;
  const quick = [
    { label: tr("Imorgon"), days: 1 },
    { label: tr("Om en vecka"), days: 7 },
    { label: tr("Om två veckor"), days: 14 },
  ];
  const plus = (days: number) => {
    const d = new Date(today + "T00:00Z");
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  return (
    <section aria-label={tr("Nästa steg")} className="mt-4 rounded-xl bg-subtle px-3.5 py-3">
      <div className="flex items-start gap-2">
        <CornerDownRight size={15} className="mt-[0.3rem] shrink-0 text-primary" aria-hidden />
        <AutoText
          key={`n-${p.id}`}
          singleLine
          value={p.next_step ?? ""}
          label={tr("Nästa steg")}
          placeholder={tr("Nästa steg…")}
          onSave={(next_step) => onPatch({ next_step })}
          className="min-w-0 flex-1 resize-none bg-transparent py-0.5 text-sm font-medium outline-none"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-[23px] text-xs">
        <span className="text-muted">{tr("Följ upp")}</span>
        <DateInput
          key={p.follow_up_on ?? "none"}
          value={p.follow_up_on}
          onSave={(follow_up_on) => onPatch({ follow_up_on })}
          label={tr("Följ upp")}
          className={`h-7 rounded-md border border-transparent bg-transparent px-1 text-xs outline-none hover:border-line focus:border-primary ${
            p.follow_up_on ? (overdue ? "text-alert" : "text-ink") : "text-muted"
          }`}
        />
        {p.follow_up_on && (
          <>
            <span className={overdue ? "text-alert" : "text-muted"}>({label(p.follow_up_on, today)})</span>
            <button type="button" aria-label={tr("Ta bort uppföljning")} onClick={() => onPatch({ follow_up_on: null })} className="rounded p-0.5 text-muted hover:text-ink">
              <X size={12} />
            </button>
          </>
        )}
        <span className="ml-auto flex gap-1">
          {quick.map((q) => (
            <button
              key={q.days}
              type="button"
              onClick={() => onPatch({ follow_up_on: plus(q.days) })}
              className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-2 hover:border-line-strong hover:text-ink"
            >
              {q.label}
            </button>
          ))}
        </span>
      </div>
    </section>
  );
}

/** Datumfält: ett val i kalendern sparas direkt, det man skriver först när man lämnar fältet eller trycker Enter. */
function DateInput({ value, onSave, label, className }: { value: string | null; onSave: (d: string | null) => void; label: string; className: string }) {
  const [draft, setDraft] = useState(value ?? "");
  const typing = useRef(false);
  return (
    <input
      type="date"
      value={draft}
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape" && typing.current) {
          e.preventDefault(); // avbryter bara det skrivna, panelen står kvar
          e.stopPropagation();
          typing.current = false;
          e.currentTarget.value = value ?? "";
          setDraft(value ?? "");
        } else if (e.key !== "Tab") typing.current = true;
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        if (!typing.current && e.target.value !== (value ?? "")) onSave(e.target.value || null);
      }}
      onBlur={(e) => {
        if (!typing.current) return;
        typing.current = false;
        // Halvskrivet datum: tillbaka till det som gällde
        if (e.target.validity.badInput || (draft && draft < "1900")) {
          e.target.value = value ?? "";
          return setDraft(value ?? "");
        }
        if (draft !== (value ?? "")) onSave(draft || null);
      }}
      className={className}
    />
  );
}

// ---------- Kontakter ----------

type Draft = { id?: string; name: string; title: string; email: string; phone: string };
const toDraft = (c?: ProspectContact): Draft => ({ id: c?.id, name: c?.name ?? "", title: c?.title ?? "", email: c?.email ?? "", phone: c?.phone ?? "" });

function Contacts({ prospect: p, onLocal }: { prospect: Prospect; onLocal: (change: Partial<Prospect>) => void }) {
  const tr = useT();
  const [editing, setEditing] = useState<string | null>(null);
  const list = p.contacts;

  async function save(d: Draft): Promise<string | void> {
    const res = await safeAction(saveContact(p.id, { id: d.id, name: d.name, title: d.title || null, email: d.email || null, phone: d.phone || null }, list.length));
    if (res.error || !res.id) return res.error ?? tr("Kontakten kunde inte sparas.");
    const saved: ProspectContact = { id: res.id, name: d.name.trim(), title: d.title.trim() || null, email: d.email.trim() || null, phone: d.phone.trim() || null };
    onLocal({ contacts: d.id ? list.map((c) => (c.id === d.id ? saved : c)) : [...list, saved] });
    setEditing(null);
  }

  return (
    <section className="mt-8">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-medium text-ink">
          {tr("Kontakter")} {list.length > 0 && <span>· {list.length}</span>}
        </h3>
        {editing !== "new" && (
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink"
          >
            <Plus size={12} aria-hidden />
            {tr("Lägg till kontakt")}
          </button>
        )}
      </div>
      <ul className="mt-2 space-y-2">
        {list.map((c) =>
          editing === c.id ? (
            <li key={c.id}>
              <ContactForm initial={toDraft(c)} onSave={save} onCancel={() => setEditing(null)} />
            </li>
          ) : (
            <li key={c.id} className="group flex items-start gap-3 rounded-xl border border-line px-3.5 py-3">
              <Avatar name={c.name || c.email || "?"} size="md" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {c.name || c.email}
                  {c.title && <span className="font-normal text-muted"> · {c.title}</span>}
                </p>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">
                      <Mail size={12} aria-hidden />
                      {c.email}
                    </a>
                  )}
                  {c.phone && (
                    <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">
                      <Phone size={12} aria-hidden />
                      {c.phone}
                    </a>
                  )}
                  {!c.email && !c.phone && <span className="text-muted">{tr("Ingen e-post eller telefon än")}</span>}
                </div>
              </div>
              <span className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <button type="button" onClick={() => setEditing(c.id)} aria-label={tr("Ändra {name}", { name: c.name || c.email || "" })} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    onLocal({ contacts: list.filter((x) => x.id !== c.id) });
                    const res = await safeAction(deleteContact(p.id, c.id));
                    if (res.error) onLocal({ contacts: list });
                  }}
                  aria-label={tr("Ta bort {name}", { name: c.name || c.email || "" })}
                  className="rounded-md p-1 text-muted hover:bg-subtle hover:text-alert"
                >
                  <Trash2 size={14} />
                </button>
              </span>
            </li>
          ),
        )}
        {editing === "new" && (
          <li>
            <ContactForm initial={toDraft()} onSave={save} onCancel={() => setEditing(null)} />
          </li>
        )}
      </ul>
    </section>
  );
}

function ContactForm({ initial, onSave, onCancel }: { initial: Draft; onSave: (d: Draft) => Promise<string | void>; onCancel: () => void }) {
  const tr = useT();
  const [d, setD] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setD((cur) => ({ ...cur, [k]: e.target.value }));
  return (
    <form
      className="space-y-2 rounded-xl border border-line bg-subtle/60 p-3"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const err = await onSave(d);
          if (err) setError(err);
        });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <input autoFocus value={d.name} onChange={set("name")} placeholder={tr("Namn")} aria-label={tr("Namn")} className={field} />
        <input value={d.title} onChange={set("title")} placeholder={tr("Roll")} aria-label={tr("Roll")} className={field} />
        <input type="email" value={d.email} onChange={set("email")} placeholder={tr("E-post")} aria-label={tr("E-post")} className={field} />
        <input type="tel" value={d.phone} onChange={set("phone")} placeholder={tr("Telefon")} aria-label={tr("Telefon")} className={field} />
      </div>
      {error && <p className="text-xs text-alert">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
          {tr("Avbryt")}
        </button>
        <button
          type="submit"
          aria-busy={pending}
          disabled={pending || !(d.name.trim() || d.email.trim() || d.phone.trim())}
          className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {pending ? tr("Sparar…") : tr("Spara kontakt")}
        </button>
      </div>
    </form>
  );
}

// ---------- Aktivitet ----------

/** Logga något du gjort: välj typ (samtal, mejl, möte, offert, anteckning) och skriv vad som hände. */
function Composer({ onSave }: { onSave: (kind: ActivityKind, body: string) => Promise<string | void> }) {
  const radios = useRef<HTMLDivElement>(null);
  useRadioGroup(radios);
  const tr = useT();
  const [kind, setKind] = useState<ActivityKind>("anteckning");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLTextAreaElement>(null);
  const submit = () => {
    if (pending || !body.trim()) return;
    startTransition(async () => {
      const err = await onSave(kind, body);
      if (err) return setError(err);
      setBody("");
      setError(null);
      setKind("anteckning");
    });
  };
  return (
    <form
      className="mt-3 rounded-xl border border-line bg-surface p-3 focus-within:border-primary"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div ref={radios} onKeyDown={onRadioGroupKeyDown} role="radiogroup" aria-label={tr("Typ av aktivitet")} className="flex flex-wrap gap-1">
        {ACTIVITY_KINDS.map((k) => {
          const on = k.key === kind;
          const Icon = k.icon;
          return (
            <button
              key={k.key}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                setKind(k.key);
                input.current?.focus();
              }}
              className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs transition-colors ${
                on ? "bg-primary-soft font-medium text-primary" : "text-muted hover:bg-subtle hover:text-ink"
              }`}
            >
              <Icon size={13} aria-hidden />
              {tr(k.label)}
            </button>
          );
        })}
      </div>
      <textarea
        ref={input}
        value={body}
        rows={2}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={tr(KIND_OF[kind].placeholder)}
        aria-label={tr("Vad hände?")}
        className="field-sizing-content mt-2 max-h-60 min-h-12 w-full resize-none bg-transparent px-1 text-sm leading-relaxed outline-none placeholder:text-muted"
      />
      {error && <p role="alert" className="mt-1 text-xs text-alert">{error}</p>}
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted">
          {STATUS_FOR_KIND[kind] ? tr("Flyttar prospektet till {status}", { status: tr(STATUS_OF[STATUS_FOR_KIND[kind]!].label) }) : ""}
        </span>
        <button
          type="submit"
          aria-busy={pending}
          disabled={pending || !body.trim()}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {pending ? tr("Sparar…") : tr("Logga")}
        </button>
      </div>
    </form>
  );
}

/** Loggen, senaste först: det man skrivit som kort, statusbyten som lågmälda rader. */
function Timeline({
  prospect: p,
  activities,
  meId,
  isAdmin,
  onDelete,
}: {
  prospect: Prospect;
  activities: ProspectActivity[];
  meId: string | null;
  isAdmin: boolean;
  onDelete: (id: string) => Promise<void>;
}) {
  const tr = useT();
  const tz = useTimeZone();
  const locale = dateLocale(useLocale());
  const list = [...activities].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const statusName = (v: string | null) => (v && isProspectStatus(v) ? tr(STATUS_OF[v].label) : (v ?? ""));
  return (
    <ol className="mt-4 space-y-3">
      {list.map((a) => {
        if (a.kind === "status") return <HistoryLine key={a.id} who={a.author_name} text={tr("flyttade till {status}", { status: statusName(a.new_value) })} at={a.created_at} />;
        if (a.kind === "kund") return <HistoryLine key={a.id} who={a.author_name} text={tr("gjorde om prospektet till kunden {name}", { name: a.new_value ?? "" })} at={a.created_at} />;
        const k = KIND_OF[a.kind];
        const Icon = k.icon;
        const mine = a.author_id != null && a.author_id === meId;
        return (
          <li key={a.id} className="group flex gap-3 rounded-xl border border-line p-3.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-soft text-primary" aria-hidden>
              <Icon size={14} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="text-sm">
                  <span className="font-medium">{a.author_name ?? tr("Okänd")}</span> <span className="text-muted">{tr(k.verb)}</span>
                </span>
                <time className="text-xs text-muted" dateTime={a.created_at}>
                  {formatInTz(a.created_at, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, locale)}
                </time>
                {(mine || isAdmin) && (
                  <button
                    type="button"
                    onClick={() => onDelete(a.id)}
                    aria-label={tr("Ta bort")}
                    title={tr("Ta bort")}
                    className="ml-auto rounded-md p-1 text-muted opacity-0 transition-opacity hover:bg-subtle hover:text-alert focus:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{a.body}</p>
            </div>
          </li>
        );
      })}
      <HistoryLine who={p.created_by_name} text={tr("lade till prospektet")} at={p.created_at} />
    </ol>
  );
}

// ---------- Höger kolumn ----------

/** Bli kund: ett klick öppnar en liten ruta med namn och nyckel (förifyllda), ett till skapar kunden. */
function Convert({
  prospect: p,
  isAdmin,
  startOpen,
  onConverted,
}: {
  prospect: Prospect;
  isAdmin: boolean;
  startOpen: boolean;
  onConverted: (projectId: string, projectName: string) => Promise<void>;
}) {
  const tr = useT();
  const [open, setOpen] = useState(startOpen);
  const [name, setName] = useState(p.name);
  const [code, setCode] = useState(() => suggestCode(p.name));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  if (p.project_id) {
    return (
      <div className="mb-6 rounded-xl border border-leaf-300 bg-leaf-100 p-3.5">
        {done && <p className="mb-2 text-xs font-medium text-leaf-900">{tr("Klart! Prospektet är nu en kund.")}</p>}
        <p className="flex items-center gap-1.5 text-xs text-leaf-900">
          <Building2 size={13} aria-hidden />
          {tr("Blev kund")}
        </p>
        <Link href={`/kunder/${p.project_id}`} className="mt-1 flex items-center gap-1.5 text-sm font-medium text-ink hover:underline">
          <span className="truncate">{p.project_name ?? tr("Öppna kunden")}</span>
          <ArrowRight size={14} className="shrink-0" aria-hidden />
        </Link>
      </div>
    );
  }

  if (!isAdmin) {
    return <p className="mb-6 rounded-xl bg-subtle px-3.5 py-3 text-xs text-muted">{tr("När affären är klar kan en admin göra om prospektet till kund.")}</p>;
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mb-6 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover"
      >
        <Building2 size={15} aria-hidden />
        {tr("Gör till kund")}
      </button>
    );
  }

  return (
    <form
      className="mb-6 space-y-3 rounded-xl border border-primary-200 bg-primary-soft p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const res = await safeAction(convertProspect(p.id, { name, code }));
          if (res.error && !res.projectId) return setError(res.error);
          setError(res.error ?? null);
          setDone(true);
          await onConverted(res.projectId!, res.projectName ?? name);
        });
      }}
    >
      <p className="text-sm font-medium">{tr("Gör till kund")}</p>
      <label className="block text-xs text-ink-2">
        {tr("Kundens namn")}
        <input autoFocus required value={name} onChange={(e) => setName(e.target.value)} className={`mt-1 ${field}`} />
      </label>
      <label className="block text-xs text-ink-2">
        {tr("Nyckel")}
        <input
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3))}
          placeholder="WEB"
          className={`mt-1 w-32 font-medium tracking-wide ${field}`}
        />
        <span className="mt-1 block text-muted">{tr("Används i ärendenummer, t.ex. {code}-1. Går inte att ändra senare.", { code: code || "WEB" })}</span>
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-surface">
          {tr("Avbryt")}
        </button>
        <button
          type="submit"
          aria-busy={pending}
          disabled={pending || !name.trim() || code.length < 2}
          className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
        >
          {pending ? tr("Skapar…") : tr("Skapa kund")}
        </button>
      </div>
    </form>
  );
}

function ValueInput({ value, onSave }: { value: number | null; onSave: (v: number | null) => Promise<unknown> }) {
  const locale = dateLocale(useLocale());
  const show = (v: number | null) => (v == null ? "" : Math.round(v).toLocaleString(locale));
  const [text, setText] = useState(show(value));
  return (
    <span className="relative inline-flex items-center">
      <input
        id="prospect-value"
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={() => {
          const digits = text.replace(/[^\d]/g, "");
          const v = digits ? Number(digits) : null;
          setText(show(v));
          if (v !== value) onSave(v);
        }}
        placeholder="0"
        className="h-9 w-40 rounded-md border border-line bg-surface pl-2.5 pr-9 text-sm tabular-nums outline-none placeholder:text-muted focus:border-primary"
      />
      <span className="pointer-events-none absolute right-2.5 text-xs text-muted">kr</span>
    </span>
  );
}

function WebsiteInput({ value, onSave }: { value: string | null; onSave: (v: string | null) => Promise<unknown> }) {
  const tr = useT();
  const [text, setText] = useState(value ?? "");
  return (
    <span className="flex w-full items-center gap-1">
      <span className="relative flex-1">
        <Globe size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          id="prospect-web"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={() => {
            const t = text.trim().replace(/\/$/, "");
            setText(t);
            if (t !== (value ?? "")) onSave(t || null);
          }}
          placeholder={tr("foretaget.se")}
          className="h-9 w-full rounded-md border border-line bg-surface pl-8 pr-2 text-sm outline-none placeholder:text-muted focus:border-primary"
        />
      </span>
      {value && (
        <a href={hrefOf(value)} target="_blank" rel="noopener noreferrer" aria-label={tr("Öppna webbplatsen")} title={tr("Öppna webbplatsen")} className="rounded-md p-2 text-muted hover:bg-subtle hover:text-ink">
          <ExternalLink size={14} />
        </a>
      )}
    </span>
  );
}

function CreatedAt({ prospect: p }: { prospect: Prospect }) {
  const tz = useTimeZone();
  const locale = dateLocale(useLocale());
  return <span className="text-ink-2">{formatInTz(p.created_at, tz, { day: "numeric", month: "short", year: "numeric" }, locale)}</span>;
}

function DeleteProspect({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const tr = useT();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { asking, confirm } = useConfirmClick();
  return (
    <div className="mt-10 border-t border-line pt-4">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          confirm(id, () =>
            startTransition(async () => {
              const res = await safeAction(deleteProspect(id));
              if (res.error) return setError(res.error);
              onDeleted();
            }),
          )
        }
        className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs hover:bg-subtle hover:text-alert ${asking ? "text-alert" : "text-muted"}`}
      >
        <Trash2 size={13} aria-hidden />
        {asking ? tr("Klicka igen för att ta bort") : tr("Ta bort prospekt")}
      </button>
      {error && <p className="mt-2 text-xs text-alert">{error}</p>}
    </div>
  );
}
