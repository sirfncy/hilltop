"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check } from "lucide-react";
import { TimeEntryPanel, type QuickDraft } from "@/app/(app)/tidrapportering/TimeEntryPanel";
import { getQuickTimeOptions, type QuickTimeOptions } from "@/lib/actions/quickTime";
import type { TimeEntry } from "@/lib/data/time";
import { quickWindow } from "@/lib/desktop";
import { reloadIfStaleVersion } from "@/lib/staleVersion";
import { useT } from "@/components/LocaleProvider";

declare global {
  interface Window {
    /** Appen anropar denna varje gång fönstret visas: hämta färska timmar och ställ markören i fältet */
    __hilltopQuickShown?: () => void;
  }
}

/** Fönstret vid menyraden: formuläret för tid, som står kvar och börjar om efter varje sparad rad. */
export function QuickWindow({ initial }: { initial: QuickTimeOptions }) {
  const tr = useT();
  const [options, setOptions] = useState(initial);
  // Ny nyckel = tomt formulär (efter sparad tid, eller när fönstret visas på nytt)
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState(false);
  // Vald dag i veckan, och posten som ändras (ingen = ny tid)
  const [day, setDay] = useState<string | null>(null);
  const [editing, setEditing] = useState<TimeEntry | null>(null);
  // Det som är ifyllt för den nya raden (text, fält och val via taggar): finns kvar när du öppnat en post och går tillbaka
  const [draft, setDraft] = useState<QuickDraft | null>(null);
  // Valet Snabbt/Manuellt finns bara i webbläsaren: formuläret ritas först där, så att fel läge aldrig blinkar till
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const root = useRef<HTMLDivElement>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Bara det senaste svaret gäller, så att ett äldre som kommer fram sent inte skriver över ett nyare
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const mine = ++latest.current;
    getQuickTimeOptions()
      .then((next) => {
        if (mine === latest.current) setOptions(next);
      })
      // Utan nät står de gamla siffrorna kvar. Har Hilltop uppdaterats sedan fönstret laddades laddas det om.
      .catch((e) => reloadIfStaleVersion(e));
  }, []);

  useEffect(() => {
    window.__hilltopQuickShown = () => {
      refresh();
      setDraft(null);
      setEditing(null);
      setDay(null);
      setRound((r) => r + 1);
    };
    return () => {
      delete window.__hilltopQuickShown;
    };
  }, [refresh]);

  // Fönstret är precis så högt som innehållet (fälten kan fällas ut). Får det inte plats på skärmen
  // rullar formuläret inne i kortet – därför mäts även det som ligger utanför det synliga.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let last = 0;
    const fit = () => {
      const form = el.querySelector("form");
      const hidden = form ? form.scrollHeight - form.clientHeight : 0;
      // En öppen väljare under en tagg (Kund, Tid …) ska också få plats i fönstret
      const menu = document.querySelector("[data-chip-menu]")?.getBoundingClientRect().bottom ?? 0;
      const height = Math.ceil(Math.max(el.getBoundingClientRect().height + hidden, menu + 12));
      // Varje tangenttryck ändrar sidan lite: säg bara till appen när höjden faktiskt är en annan
      if (height === last) return;
      last = height;
      quickWindow("resize", height);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    const watch = () => el.querySelectorAll("form, form > *").forEach((part) => observer.observe(part));
    watch();
    // Formuläret byts ut efter varje sparad rad – de nya delarna ska också bevakas
    const mutations = new MutationObserver(() => {
      watch();
      fit();
    });
    mutations.observe(document.body, { childList: true, subtree: true });
    fit();
    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, []);

  // Avbryt eller Esc: lämnar ändringen om en post är öppen, annars stängs fönstret
  const close = useCallback(() => {
    if (!editing) return quickWindow("close");
    setEditing(null);
    setRound((r) => r + 1);
  }, [editing]);
  const changed = useCallback(() => {
    quickWindow("saved");
    refresh();
    setEditing(null);
    setRound((r) => r + 1);
  }, [refresh]);
  const onSaved = useCallback(() => {
    if (!editing) setDraft(null); // den nya raden är sparad
    changed();
    setSaved(true);
    clearTimeout(savedTimer.current);
    savedTimer.current = setTimeout(() => setSaved(false), 2500);
  }, [changed, editing]);
  const onDay = useCallback(
    (iso: string) => {
      setDay(iso);
      // Byter du dag mitt i en ändring lämnas ändringen, så att posten inte flyttas av misstag
      if (editing) {
        setEditing(null);
        setRound((r) => r + 1);
      }
    },
    [editing],
  );
  const onEdit = useCallback((entry: TimeEntry, filled: QuickDraft) => {
    setDraft(filled);
    setEditing(entry);
    setRound((r) => r + 1);
  }, []);
  const date = day ?? options.todayISO;

  return (
    // Fönstret är genomskinligt: kortet har rundade hörn och egen skugga, med luft runt om för skuggan
    <div ref={root} className="p-3">
      <div className="relative flex max-h-[calc(100vh-1.5rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-float">
      {mounted && (
      <TimeEntryPanel
        key={`${round}-${options.todayISO}`}
        projects={options.projects}
        workTypes={options.workTypes}
        defaultWorkTypeId={options.defaultWorkTypeId}
        start={editing ? { date: editing.date, entry: editing } : { date }}
        box={{ week: options.week, todayISO: options.todayISO, onDay, onEdit, onRemoved: changed, draft: editing ? null : draft }}
        onClose={close}
        onSaved={onSaved}
      />
      )}
      {saved && (
        <p role="status" className="fade-in pointer-events-none absolute bottom-[18px] left-6 inline-flex items-center gap-1 rounded-full bg-leaf-700 px-2.5 py-1 text-xs font-medium text-on-primary">
          <Check size={13} strokeWidth={3} aria-hidden />
          {tr("Sparat")}
        </p>
      )}
      </div>
    </div>
  );
}
