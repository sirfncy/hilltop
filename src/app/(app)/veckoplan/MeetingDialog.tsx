"use client";

import { useEffect, useState, useTransition } from "react";
import { AlertTriangle, Check, MapPin, Video, X } from "lucide-react";
import { Avatar } from "@/components/AssigneeMenu";
import { SearchSelect } from "@/components/SearchSelect";
import { checkAvailability, listMeetingRooms, sendMeetingInvite, type Availability } from "@/lib/actions/meetings";
import type { MeetingRoom } from "@/lib/google";
import type { Person } from "@/lib/types";

const field = "mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary";

/** Skicka en mötesinbjudan via Google Kalender: titel, tid, deltagare, rum eller Google Meet. */
export function MeetingDialog({ people, defaultDate, onClose }: { people: Person[]; defaultDate: string; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [start, setStart] = useState("10:00");
  const [end, setEnd] = useState("11:00");
  const [attendees, setAttendees] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [online, setOnline] = useState(true);
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [rooms, setRooms] = useState<MeetingRoom[] | null>(null);
  const [roomId, setRoomId] = useState("");
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ meet?: string; link?: string } | null>(null);
  const [pending, startTransition] = useTransition();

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
  const room = online ? null : (rooms?.find((r) => r.id === roomId) ?? null);
  const nameOf = (id: string) => (id === room?.id ? room.name : (personOf(id)?.full_name ?? id));

  // Rummen hämtas först när man väljer "På plats"
  useEffect(() => {
    if (online || rooms) return;
    let alive = true;
    listMeetingRooms().then((r) => alive && setRooms(r));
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
      checkAvailability({ date, start, end, attendees: list, roomId: roomToCheck }).then((a) => alive && setAvailability(a));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [date, start, end, attendeeKey, roomToCheck]);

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
      <div className="fixed inset-0 z-40 bg-ink/10" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label="Nytt möte" className="fixed left-1/2 top-16 z-50 w-full max-w-lg -translate-x-1/2 rounded-xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-medium">Nytt möte</h2>
          <button type="button" onClick={onClose} aria-label="Stäng" className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </div>

        {done ? (
          <div className="mt-4 space-y-3 text-sm">
            <p>Inbjudan är skickad till {attendees.length} {attendees.length === 1 ? "person" : "personer"}.</p>
            {done.meet && (
              <p>
                Meet-länk:{" "}
                <a href={done.meet} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                  {done.meet.replace("https://", "")}
                </a>
              </p>
            )}
            {done.link && (
              <a href={done.link} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                Öppna i Google Kalender
              </a>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="rounded-md bg-primary px-3 py-1.5 font-medium text-white hover:bg-primary-hover">
                Klar
              </button>
            </div>
          </div>
        ) : (
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              startTransition(async () => {
                const res = await sendMeetingInvite({
                  title,
                  date,
                  start,
                  end,
                  attendees: query ? [...attendees, query] : attendees,
                  description,
                  online,
                  location,
                  room,
                });
                if (res.error) return setError(res.error);
                setError(null);
                setDone(res);
              });
            }}
          >
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titel" aria-label="Titel" className={field} />

            <div className="grid grid-cols-[1fr_auto_auto] gap-2">
              <label className="text-xs text-ink-2">
                Dag
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
              </label>
              <label className="text-xs text-ink-2">
                Från
                <input type="time" step={900} value={start} onChange={(e) => moveStart(e.target.value)} className={field} />
              </label>
              <label className="text-xs text-ink-2">
                Till
                <input type="time" step={900} value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
              </label>
            </div>

            <div>
              <span className="text-xs text-ink-2">Deltagare</span>
              <div className="relative mt-1 flex flex-wrap items-center gap-1.5 rounded-lg border border-line px-2 py-1.5 focus-within:border-primary">
                {attendees.map((a) => {
                  const p = personOf(a);
                  return (
                    <span key={a} className="flex items-center gap-1 rounded-full bg-subtle py-0.5 pl-0.5 pr-1.5 text-xs">
                      <Avatar name={p?.full_name ?? a} src={p?.avatar_url} />
                      {p?.full_name ?? a}
                      <button type="button" aria-label={`Ta bort ${a}`} onClick={() => setAttendees(attendees.filter((x) => x !== a))} className="text-muted hover:text-ink">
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
                  placeholder={attendees.length ? "" : "Namn eller e-post"}
                  aria-label="Lägg till deltagare"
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

            <div role="radiogroup" aria-label="Var" className="grid grid-cols-2 gap-2">
              {[
                { value: true, label: "Digitalt", hint: "Google Meet-länk skapas", Icon: Video },
                { value: false, label: "På plats", hint: "Ange rum eller adress", Icon: MapPin },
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
                {rooms && rooms.length > 0 && (
                  <SearchSelect
                    label="Rum"
                    placeholder="Välj rum…"
                    emptyLabel="Inget rum"
                    options={rooms.map((r) => ({ value: r.id, label: roomHint(r) ? `${r.name} (${roomHint(r)})` : r.name }))}
                    value={roomId}
                    onChange={setRoomId}
                  />
                )}
                {room?.capacity != null && attendees.length + 1 > room.capacity && (
                  <p role="status" className="flex items-center gap-1.5 text-sm text-sun-900">
                    <AlertTriangle size={14} aria-hidden />
                    {room.name} har {room.capacity} platser – mötet har {attendees.length + 1} personer med dig.
                  </p>
                )}
                {!room && (
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder={rooms?.length ? "…eller skriv en adress" : "Rum eller adress"}
                    aria-label="Plats"
                    className={field}
                  />
                )}
              </div>
            )}

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Beskrivning (valfritt)"
              aria-label="Beskrivning"
              rows={3}
              className={`${field} resize-none`}
            />

            <AvailabilityNote availability={availability} nameOf={nameOf} />

            {error && <p role="alert" className="text-sm text-alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle">
                Avbryt
              </button>
              <button type="submit" disabled={pending} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
                {pending ? "Skickar…" : "Skicka inbjudan"}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

/** "SH, våning 2 · 4 platser" */
const roomHint = (r: MeetingRoom) => [r.location, r.capacity ? `${r.capacity} platser` : null].filter(Boolean).join(" · ");

/** Visar vilka deltagare och rum som redan är bokade under mötets tid. */
function AvailabilityNote({ availability, nameOf }: { availability: Availability | null; nameOf: (id: string) => string }) {
  if (!availability) return null;
  const { busy, unknown, checked } = availability;
  return (
    <div role="status" aria-live="polite" className="space-y-1.5 text-sm">
      {busy.length > 0 ? (
        <div className="rounded-lg bg-sun-100 px-3 py-2 text-sun-900">
          <p className="flex items-center gap-1.5 font-medium">
            <AlertTriangle size={14} aria-hidden />
            Redan bokat under den tiden
          </p>
          <ul className="mt-1 space-y-0.5">
            {busy.map((b) => (
              <li key={b.id}>
                {nameOf(b.id)} <span className="opacity-70">· {b.times.join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : unknown.length === checked ? null : (
        <p className="flex items-center gap-1.5 text-ink-2">
          <Check size={14} className="text-primary" aria-hidden />
          {unknown.length > 0 ? "De vi kan se är lediga." : "Alla är lediga."}
        </p>
      )}
      {unknown.length > 0 && (
        <p className="text-xs text-muted">Kan inte se kalendern för {unknown.map(nameOf).join(", ")} (utanför organisationen).</p>
      )}
    </div>
  );
}
