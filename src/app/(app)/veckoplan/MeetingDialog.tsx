"use client";

import { onRadioGroupKeyDown, useRadioGroup } from "@/lib/hooks/useRadioGroup";
import { useEffect, useRef, useState, useTransition } from "react";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { Check, MapPin, Video, X } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { SearchSelect } from "@/components/SearchSelect";
import { cancelMeeting, sendMeetingInvite, updateMeeting, type Availability } from "@/lib/actions/meetings";
import type { MeetingRoom } from "@/lib/google";
import type { Person } from "@/lib/types";
import { Notice } from "@/components/Notice";
import { useT } from "@/components/LocaleProvider";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { todayInTz, zonedToUtc } from "@/lib/timezone";
import { read } from "@/lib/read";
import { actionErrorText, safeAction } from "@/lib/safeAction";
import { useConfirmClick } from "@/lib/hooks/useConfirmClick";

type Tr = (text: string, vars?: Record<string, string | number>) => string;

/** Har mötets start redan passerat? Pågående kvart räknas inte som passerad. */
const hasPassed = (date: string, start: string, tz: string) => Date.parse(zonedToUtc(date, start, tz)) < Date.now() - 15 * 60_000;

const field = "mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary";

/**
 * Skicka en mötesinbjudan via Google Kalender: titel, tid, deltagare, rum eller Google Meet.
 * Med eventId redigeras ett befintligt möte (flytta, ändra, avboka).
 */
export function MeetingDialog({
  eventId,
  defaultTitle,
  people,
  defaultDate,
  defaultStart,
  defaultEnd,
  onTimeChange,
  onClose,
}: {
  /** Google-händelsen som redigeras – utan den skapas ett nytt möte */
  eventId?: string;
  defaultTitle?: string;
  people: Person[];
  defaultDate: string;
  defaultStart?: string | null;
  defaultEnd?: string | null;
  /** Säger till kalendern när dag eller tid ändras, så att markeringen flyttar med */
  onTimeChange?: (time: { date: string; start: string; end: string }) => void;
  onClose: () => void;
}) {
  const radios = useRef<HTMLDivElement>(null);
  useRadioGroup(radios);
  const tr = useT();
  const tz = useTimeZone();
  const [title, setTitle] = useState(defaultTitle ?? "");
  // Befintligt möte: hämtas från Google när dialogen öppnas
  const [loaded, setLoaded] = useState(!eventId);
  const [canEdit, setCanEdit] = useState(true);
  const [original, setOriginal] = useState<{ start: string; end: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [savedRoom, setSavedRoom] = useState<MeetingRoom | null>(null);
  const [date, setDate] = useState(defaultDate);
  const [start, setStart] = useState(defaultStart ?? "10:00");
  const [end, setEnd] = useState(defaultEnd ?? "11:00");
  const [attendees, setAttendees] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [online, setOnline] = useState(true);
  const [description, setDescription] = useState("");
  const [rooms, setRooms] = useState<MeetingRoom[] | null>(null);
  const [roomId, setRoomId] = useState("");
  const [availability, setAvailability] = useState<Availability | null>(null);
  /** Rum som är bokade under mötets tid, och för vilken tid listan gäller */
  const [taken, setTaken] = useState<{ key: string; ids: ReadonlySet<string> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { asking, confirm } = useConfirmClick();

  const q = query.trim().toLowerCase();
  const suggestions = q
    ? people.filter((p) => p.email && !attendees.includes(p.email.toLowerCase()) && `${p.full_name ?? ""} ${p.email}`.toLowerCase().includes(q)).slice(0, 5)
    : [];
  const add = (email: string) => {
    const clean = email.trim().toLowerCase();
    if (clean && !attendees.includes(clean)) setAttendees([...attendees, clean]);
    setQuery("");
  };
  const personOf = (email: string) => people.find((p) => p.email?.toLowerCase() === email);
  // Mötets bokade rum finns alltid med i listan, även om det inte är ett av husets rum
  const roomList = rooms && savedRoom && !rooms.some((r) => r.id === savedRoom.id) ? [...rooms, savedRoom] : rooms;
  const room = online ? null : (roomList?.find((r) => r.id === roomId) ?? null);
  const editing = Boolean(eventId);
  const locked = editing && (!loaded || !canEdit);
  const dialog = useRef<HTMLDivElement>(null);
  useFocusTrap(dialog, onClose);

  useEffect(() => {
    if (!eventId) return;
    let alive = true;
    const failed = (e: unknown) => ({ error: actionErrorText(e) });
    read("loadMeeting", eventId).catch(failed).then((m) => {
      if (!alive) return;
      if ("error" in m) {
        setError(m.error);
        setCanEdit(false);
        return setLoaded(true);
      }
      if (m.title) setTitle(m.title);
      if (m.date) {
        setDate(m.date);
        setStart(m.start);
        setEnd(m.end);
        setOriginal(m.original);
      }
      setAttendees(m.attendees);
      setOnline(m.online);
      setDescription(m.description);
      if (m.room) {
        setSavedRoom(m.room);
        setRoomId(m.room.id);
      }
      setCanEdit(m.canEdit);
      setLink(m.link);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [eventId]);
  const nameOf = (id: string) => (id === room?.id ? room.name : (personOf(id)?.full_name ?? id));

  useEffect(() => {
    onTimeChange?.({ date, start, end });
  }, [date, start, end, onTimeChange]);

  // Rummen hämtas först när man väljer "På plats"
  useEffect(() => {
    if (online || rooms) return;
    let alive = true;
    read("listMeetingRooms")
      .then((r) => alive && setRooms(r))
      .catch((e) => alive && setError(actionErrorText(e))); // rummen hämtas igen nästa gång "På plats" väljs
    return () => {
      alive = false;
    };
  }, [online, rooms]);

  // Kolla om deltagare och rum redan är bokade – en kort stund efter senaste ändringen
  const roomToCheck = room?.id ?? null;
  const attendeeKey = attendees.join(",");
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      const list = attendeeKey ? attendeeKey.split(",") : [];
      if (list.length === 0 && !roomToCheck) return setAvailability(null);
      read("checkAvailability", { date, start, end, attendees: list, roomId: roomToCheck, ignore: original })
        .then((a) => alive && setAvailability(a))
        .catch(() => alive && setAvailability(null)); // okänt – visa inget hellre än något gammalt
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [date, start, end, attendeeKey, roomToCheck, original]);

  // Vilka rum är upptagna under mötets tid? Upptagna rum går inte att välja.
  const timeKey = `${date} ${start} ${end}`;
  const roomIdsKey = online || !roomList ? "" : roomList.map((r) => r.id).join(",");
  useEffect(() => {
    if (!roomIdsKey) return;
    let alive = true;
    const timer = setTimeout(() => {
      const [d, s, e] = timeKey.split(" ");
      read("busyRooms", { date: d, start: s, end: e, roomIds: roomIdsKey.split(","), ignore: original }).then(
        (ids) => alive && setTaken(ids ? { key: timeKey, ids: new Set(ids) } : null),
        () => alive && setTaken(null),
      );
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [timeKey, roomIdsKey, original]);
  const takenNow = taken?.key === timeKey ? taken.ids : null;
  const roomTaken = Boolean(room && (takenNow?.has(room.id) || availability?.busy.some((b) => b.id === room.id)));

  // Ny starttid flyttar sluttiden lika mycket
  const moveStart = (next: string) => {
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const length = Math.max(15, toMin(end) - toMin(start));
    const e = Math.min(23 * 60 + 59, toMin(next) + length);
    setStart(next);
    setEnd(`${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}`);
  };

  return (
    <>
      <div className="fade-in fixed inset-0 z-40 scrim-dim" onClick={onClose} aria-hidden />
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={editing ? tr("Möte") : tr("Nytt möte")} className="dialog fixed left-1/2 top-16 z-50 w-full max-w-lg -translate-x-1/2 rounded-xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-medium">{editing ? tr("Möte") : tr("Nytt möte")}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </div>

          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (locked || pending) return;
              // Ett möte som redan börjat får ändras så länge det inte flyttas bakåt i tiden
              const moved = !original || zonedToUtc(date, start, tz) !== new Date(original.start).toISOString();
              if (moved && hasPassed(date, start, tz)) return setError(tr("Tiden har redan passerat. Välj en senare tid."));
              startTransition(async () => {
                const input = {
                  title,
                  date,
                  start,
                  end,
                  attendees: query ? [...attendees, query] : attendees,
                  description,
                  online,
                  location: "",
                  room,
                };
                const res = eventId ? await safeAction(updateMeeting(eventId, input)) : await safeAction(sendMeetingInvite(input));
                if (res.error) return setError(res.error);
                onClose(); // Rakt tillbaka till veckoplanen, där mötet syns

              });
            }}
          >
            {editing && loaded && !canEdit && !error && (
              <Notice tone="info">
                {tr("Bara den som bjöd in kan ändra eller avboka mötet.")}{" "}
                {link && (
                  <a href={link} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    {tr("Öppna i Google Kalender")}
                  </a>
                )}
              </Notice>
            )}
            <fieldset disabled={locked} className="space-y-4 disabled:opacity-60">
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("Titel")} aria-label={tr("Titel")} className={field} />

            <div className="grid grid-cols-[1fr_auto_auto] gap-2">
              <label className="text-xs text-ink-2">
                {tr("Dag")}
                <input type="date" required min={todayInTz(tz)} value={date} onChange={(e) => setDate(e.target.value)} className={field} />
              </label>
              <label className="text-xs text-ink-2">
                {tr("Från")}
                <input type="time" required step={900} value={start} onChange={(e) => moveStart(e.target.value)} className={field} />
              </label>
              <label className="text-xs text-ink-2">
                {tr("Till")}
                <input type="time" required step={900} value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
              </label>
            </div>

            <div>
              <span className="text-xs text-ink-2">{tr("Deltagare")}</span>
              <div className="relative mt-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-line px-2 py-1.5 focus-within:border-primary">
                {attendees.map((a) => {
                  const p = personOf(a);
                  return (
                    <span key={a} className="flex items-center gap-1 rounded-full bg-subtle py-0.5 pl-0.5 pr-1.5 text-xs">
                      <Avatar name={p?.full_name ?? a} src={p?.avatar_url} />
                      {p?.full_name ?? a}
                      <button type="button" aria-label={tr("Ta bort {name}", { name: a })} onClick={() => setAttendees(attendees.filter((x) => x !== a))} className="text-muted hover:text-ink">
                        <X size={12} />
                      </button>
                    </span>
                  );
                })}
                <input
                  value={query}
                  onChange={(e) => {
                    // Inklistrade listor ("a@x.se, b@x.se") blir en deltagare var
                    const parts = e.target.value.split(/[,;\s]+/);
                    if (parts.length === 1) return setQuery(e.target.value);
                    const done = parts.slice(0, -1).map((x) => x.trim().toLowerCase()).filter(Boolean);
                    setAttendees((list) => [...list, ...done.filter((x) => !list.includes(x))]);
                    setQuery(parts[parts.length - 1]);
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === "," || e.key === "Tab") && query.trim()) {
                      e.preventDefault();
                      add(suggestions[0]?.email ?? query);
                    }
                    if (e.key === "Backspace" && !query && attendees.length) setAttendees(attendees.slice(0, -1));
                  }}
                  placeholder={attendees.length ? "" : tr("Namn eller e-post")}
                  aria-label={tr("Lägg till deltagare")}
                  className="min-w-32 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none"
                />
                {suggestions.length > 0 && (
                  <ul className="absolute left-0 top-full z-10 mt-1 w-full rounded-lg border border-line bg-surface p-1 shadow-lg">
                    {suggestions.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => add(p.email!)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
                        >
                          <Avatar name={p.full_name ?? p.email} src={p.avatar_url} />
                          {p.full_name}
                          <span className="text-xs text-muted">{p.email}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div ref={radios} onKeyDown={onRadioGroupKeyDown} role="radiogroup" aria-label={tr("Var")} className="grid grid-cols-2 gap-2">
              {[
                { value: true, label: tr("Digitalt"), hint: tr("Google Meet-länk skapas"), Icon: Video },
                { value: false, label: tr("På plats"), hint: tr("Välj ett rum"), Icon: MapPin },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={online === o.value}
                  onClick={() => setOnline(o.value)}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left ${online === o.value ? "border-primary bg-primary-soft" : "border-line hover:border-line-strong"}`}
                >
                  <o.Icon size={16} className={`mt-0.5 ${online === o.value ? "text-primary" : "text-muted"}`} />
                  <span>
                    <span className="block text-sm font-medium">{o.label}</span>
                    <span className="block text-xs text-muted">{o.hint}</span>
                  </span>
                </button>
              ))}
            </div>
            {!online && (
              <div className="space-y-2">
                {roomList && roomList.length > 0 && (
                  <SearchSelect
                    label={tr("Rum")}
                    placeholder={tr("Välj rum…")}
                    emptyLabel={tr("Inget rum")}
                    options={[...roomList]
                      .sort((a, b) => Number(takenNow?.has(a.id) ?? false) - Number(takenNow?.has(b.id) ?? false))
                      .map((r) => ({
                        value: r.id,
                        label: roomHint(r, tr) ? `${r.name} (${roomHint(r, tr)})` : r.name,
                        hint: takenNow?.has(r.id) ? tr("Upptaget") : undefined,
                        disabled: takenNow?.has(r.id) && r.id !== roomId,
                      }))}
                    value={roomId}
                    onChange={setRoomId}
                  />
                )}
                {room?.capacity != null && attendees.length + 1 > room.capacity && (
                  <Notice tone="warning">
                    {tr("{room} har {n} platser – mötet har {people} personer med dig.", { room: room.name, n: room.capacity, people: attendees.length + 1 })}
                  </Notice>
                )}
              </div>
            )}

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={tr("Beskrivning (valfritt)")}
              aria-label={tr("Beskrivning")}
              rows={3}
              className={`${field} resize-none`}
            />

            <AvailabilityNote
              availability={availability}
              nameOf={nameOf}
              onPick={(t) => {
                setStart(t.start);
                setEnd(t.end);
              }}
            />

            </fieldset>

            {roomTaken && room && <Notice tone="error">{tr("{room} är redan bokat den tiden. Välj ett annat rum eller en annan tid.", { room: room.name })}</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex items-center gap-2">
              {editing && canEdit && loaded && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    confirm("cancel", () =>
                      startTransition(async () => {
                        const res = await safeAction(cancelMeeting(eventId!));
                        if (res.error) return setError(res.error);
                        onClose();
                      }),
                    )
                  }
                  className="rounded-md px-3 py-1.5 text-sm text-epic-red-fg hover:bg-subtle disabled:opacity-50"
                >
                  {asking ? tr("Klicka igen för att avboka") : tr("Avboka möte")}
                </button>
              )}
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
                  {editing && locked ? tr("Stäng") : tr("Avbryt")}
                </button>
                {!(editing && loaded && !canEdit) && (
                  <button aria-busy={pending} type="submit" disabled={pending || roomTaken || locked} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
                    {editing ? (pending ? tr("Sparar…") : tr("Spara")) : pending ? tr("Skickar…") : tr("Skicka inbjudan")}
                  </button>
                )}
              </div>
            </div>
          </form>
      </div>
    </>
  );
}

/** "SH, våning 2 · 4 platser" */
const roomHint = (r: MeetingRoom, tr: Tr) => [r.location, r.capacity ? tr("{n} platser", { n: r.capacity }) : null].filter(Boolean).join(" · ");

/** Visar vilka deltagare och rum som redan är bokade under mötets tid. */
function AvailabilityNote({
  availability,
  nameOf,
  onPick,
}: {
  availability: Availability | null;
  nameOf: (id: string) => string;
  onPick: (time: { start: string; end: string }) => void;
}) {
  const tr = useT();
  if (!availability) return null;
  const { busy, unknown, checked, suggestions } = availability;
  return (
    <div role="status" aria-live="polite" className="space-y-1.5 text-sm">
      {busy.length > 0 ? (
        <Notice tone="warning" title={tr("Redan bokad under den tiden")}>
          <ul className="space-y-0.5">
            {busy.map((b) => (
              <li key={b.id}>
                {nameOf(b.id)} <span className="opacity-70">· {b.times.join(", ")}</span>
              </li>
            ))}
          </ul>
          {suggestions.length > 0 && (
            <div className="mt-2.5">
              <p className="text-xs opacity-80">{tr("Alla kan:")}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {suggestions.map((t) => (
                  <button
                    key={t.start}
                    type="button"
                    onClick={() => onPick(t)}
                    className="rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium text-ink hover:border-primary hover:text-primary"
                  >
                    {t.start}–{t.end}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Notice>
      ) : unknown.length === 0 || unknown.length === checked ? null : (
        <p className="flex items-center gap-1.5 text-ink-2">
          <Check size={14} className="text-primary" aria-hidden />
          {tr("De vi kan se är lediga.")}
        </p>
      )}
      {unknown.length > 0 && (
        <p className="text-xs text-muted">{tr("Kan inte se kalendern för {names} (utanför organisationen).", { names: unknown.map(nameOf).join(", ") })}</p>
      )}
    </div>
  );
}
