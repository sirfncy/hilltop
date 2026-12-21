"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { TimeEntryPanel } from "@/app/(app)/tidrapportering/TimeEntryPanel";
import { getQuickTimeOptions, type QuickTimeOptions } from "@/lib/actions/quickTime";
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
  const root = useRef<HTMLDivElement>(null);

  const refresh = useCallback(() => {
    getQuickTimeOptions()
      .then(setOptions)
      // Utan nät står de gamla siffrorna kvar. Har Hilltop uppdaterats sedan fönstret laddades laddas det om.
      .catch((e) => reloadIfStaleVersion(e));
  }, []);

  useEffect(() => {
    window.__hilltopQuickShown = () => {
      refresh();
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
    const fit = () => {
      const form = el.querySelector("form");
      const hidden = form ? form.scrollHeight - form.clientHeight : 0;
      // En öppen väljare under en tagg (Kund, Tid …) ska också få plats i fönstret
      const menu = document.querySelector("[data-chip-menu]")?.getBoundingClientRect().bottom ?? 0;
      quickWindow("resize", Math.ceil(Math.max(el.getBoundingClientRect().height + hidden, menu + 12)));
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

  const close = useCallback(() => quickWindow("close"), []);
  const onSaved = useCallback(() => {
    quickWindow("saved");
    refresh();
    setRound((r) => r + 1);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }, [refresh]);

  return (
    // Fönstret är genomskinligt: kortet har rundade hörn och egen skugga, med luft runt om för skuggan
    <div ref={root} className="p-3">
      <div className="relative flex max-h-[calc(100vh-1.5rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-float">
      <TimeEntryPanel
        key={round}
        projects={options.projects}
        workTypes={options.workTypes}
        defaultWorkTypeId={options.defaultWorkTypeId}
        start={{ date: options.todayISO }}
        box={{ week: options.week, todayISO: options.todayISO }}
        onClose={close}
        onSaved={onSaved}
      />
      {saved && (
        <p role="status" className="fade-in pointer-events-none absolute right-14 top-4 inline-flex items-center gap-1 rounded-full bg-leaf-700 px-2.5 py-1 text-xs font-medium text-on-primary">
          <Check size={13} strokeWidth={3} aria-hidden />
          {tr("Sparat")}
        </p>
      )}
      </div>
    </div>
  );
}
