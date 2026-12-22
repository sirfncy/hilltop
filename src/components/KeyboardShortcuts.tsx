"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { OPEN_SEARCH_EVENT } from "./SearchMenu";
import { useT } from "./LocaleProvider";

/** "G" och sedan en bokstav: gå till en sida. Kunder har bara sina projekt, så de får inga sidgenvägar. */
const GO_TO: Record<string, { href: string; label: string }> = {
  i: { href: "/inbox", label: "Inbox" },
  m: { href: "/mitt-arbete", label: "Mitt arbete" },
  v: { href: "/veckoplan", label: "Veckoplan" },
  k: { href: "/kunder", label: "Kunder" },
  a: { href: "/allokering", label: "Allokering" },
  t: { href: "/tidrapportering", label: "Tidrapportering" },
  s: { href: "/support", label: "Support" },
};

/** Fält i den öppna ärendepanelen som en bokstav öppnar (knappen i [data-shortcut="…"] klickas). */
const PANEL_KEYS: Record<string, string> = { s: "status", a: "assignee", p: "priority", f: "watch" };

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

const visible = (el: HTMLElement) => el.offsetParent !== null || el.getClientRects().length > 0;

/**
 * Kortkommandon för hela appen, som i Linear. "?" visar listan.
 *  /        sök (samma som ⌘K)          C       nytt ärende (finns i Skapa-menyn)
 *  J / K    nästa / föregående ärende   Enter   öppna ärendet
 *  S A P F  i ett öppet ärende: status, tilldela, prioritet, följ
 *  G + bokstav  gå till en sida
 */
export function KeyboardShortcuts({ customer = false }: { customer?: boolean }) {
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const pendingG = useRef<number>(0);

  // Piltangenter i alla menyer och vallistor (Status, Prioritet, Tilldelad …): pil ner/upp flyttar
  // mellan valen, Home/End hoppar till första/sista. Menyer som själva hanterar pilarna lämnas ifred.
  useEffect(() => {
    const POPUP = '[role="listbox"], [role="menu"]';
    const onKey = (e: KeyboardEvent) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const at = document.activeElement as HTMLElement | null;
      if (!at) return;
      let popup = at.closest<HTMLElement>(POPUP);
      if (!popup && at.getAttribute("aria-expanded") === "true" && at.hasAttribute("aria-haspopup")) {
        // Menyn ligger oftast bredvid knappen; annars (portal) är det den som senast öppnades
        popup = at.parentElement?.querySelector<HTMLElement>(POPUP) ?? [...document.querySelectorAll<HTMLElement>(POPUP)].at(-1) ?? null;
      }
      if (!popup) return;
      const items = [...popup.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [role="option"][tabindex], [role^="menuitem"][tabindex]')].filter(visible);
      if (!items.length) return;
      const i = items.indexOf(at);
      const next =
        e.key === "Home" ? 0
        : e.key === "End" ? items.length - 1
        : i === -1 ? (e.key === "ArrowDown" ? 0 : items.length - 1)
        : (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      e.preventDefault();
      items[next].focus();
    };
    // Esc i en öppen meny: när menyn stängs och markeringen annars skulle försvinna (hamna på
    // sidan) går den tillbaka till knappen som öppnade menyn.
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const trigger = [...document.querySelectorAll<HTMLElement>('[aria-expanded="true"]')].at(-1);
      if (!trigger) return;
      setTimeout(() => {
        if (document.activeElement === document.body && trigger.isConnected && trigger.getAttribute("aria-expanded") !== "true") trigger.focus();
      }, 0);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("keydown", onEscape, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keydown", onEscape, true);
    };
  }, []);

  // G och sedan en bokstav inom en sekund. Fångas före andra kortkommandon på samma bokstav
  // (T öppnar annars tidsregistreringen i stället för att gå till Tidrapportering).
  useEffect(() => {
    if (customer) return;
    const onGoTo = (e: KeyboardEvent) => {
      if (help || e.metaKey || e.ctrlKey || e.altKey || e.repeat || isTyping(e.target)) return;
      const to = GO_TO[e.key.toLowerCase()];
      if (!to || !pendingG.current || Date.now() - pendingG.current >= 1000) return;
      pendingG.current = 0;
      e.preventDefault();
      e.stopPropagation();
      router.push(to.href);
    };
    document.addEventListener("keydown", onGoTo, true);
    return () => document.removeEventListener("keydown", onGoTo, true);
  }, [customer, help, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat || isTyping(e.target)) return;
      const key = e.key.toLowerCase();

      if (e.key === "?") {
        e.preventDefault();
        setHelp((v) => !v);
        return;
      }
      if (help) return;

      // (G och sedan en bokstav tas om hand av lyssnaren nedan, före alla andra)
      pendingG.current = 0;

      // Den öppna ärendepanelen: bokstaven öppnar fältets meny
      const field = PANEL_KEYS[key] && document.querySelector<HTMLElement>(`[data-shortcut="${PANEL_KEYS[key]}"]`);
      if (field && visible(field)) {
        const button = field.matches("button") ? field : field.querySelector<HTMLElement>("button");
        if (button && !button.hasAttribute("disabled")) {
          e.preventDefault();
          button.click();
          button.focus();
        }
        return;
      }

      // Övriga kortkommandon gäller inte när en panel eller dialog är öppen
      if (document.querySelector('[role="dialog"]')) return;

      if (e.key === "/") {
        e.preventDefault();
        window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
        return;
      }
      if (key === "g" && !e.shiftKey) {
        pendingG.current = Date.now();
        return;
      }
      if (key === "j" || key === "k") {
        const items = [...document.querySelectorAll<HTMLElement>("[data-task-nav]")].filter(visible);
        if (!items.length) return;
        e.preventDefault();
        const at = items.indexOf(document.activeElement as HTMLElement);
        const next = at === -1 ? (key === "j" ? 0 : items.length - 1) : Math.min(items.length - 1, Math.max(0, at + (key === "j" ? 1 : -1)));
        items[next].focus();
        items[next].scrollIntoView({ block: "nearest" });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router, customer, help]);

  return help ? <ShortcutHelp customer={customer} onClose={() => setHelp(false)} /> : null;
}

function ShortcutHelp({ customer, onClose }: { customer: boolean; onClose: () => void }) {
  const tr = useT();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, onClose);

  const groups: { title: string; rows: [keys: string[], label: string][] }[] = [
    {
      title: tr("Överallt"),
      rows: [
        [["/"], tr("Sök")],
        [["⌘", "K"], tr("Sök")],
        [["C"], tr("Nytt ärende")],
        [["?"], tr("Visa kortkommandon")],
      ],
    },
    {
      title: tr("Ärendelistor och bräden"),
      rows: [
        [["J"], tr("Nästa ärende")],
        [["K"], tr("Föregående ärende")],
        [["Enter"], tr("Öppna ärendet")],
        [["Alt", "←/→"], tr("Flytta kortet en kolumn (brädet)")],
      ],
    },
    {
      title: tr("I ett öppet ärende"),
      rows: [
        [["S"], tr("Ändra status")],
        [["A"], tr("Tilldela")],
        [["P"], tr("Ändra prioritet")],
        [["F"], tr("Följ / sluta följa")],
        [["Esc"], tr("Stäng")],
      ],
    },
    ...(customer
      ? []
      : [{ title: tr("Veckoplan"), rows: [[["Shift", "↑/↓"], tr("Kortare eller längre tid (kryssrutan markerad)")]] as [string[], string][] },
        { title: tr("Gå till"), rows: Object.values(GO_TO).map((g, i) => [["G", Object.keys(GO_TO)[i].toUpperCase()], tr(g.label)] as [string[], string]) }]),
  ];

  // Portal till <body>: rutan ska ligga över docken och sidans paneler
  return createPortal(
    <>
      <div className="fixed inset-0 z-40 scrim-dim" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="fixed left-1/2 top-1/2 z-50 max-h-[85dvh] w-[min(40rem,94vw)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-surface shadow-lg"
      >
        <header className="flex items-center border-b border-line px-6 py-3">
          <h2 id="shortcuts-title" className="font-display text-lg font-medium">
            {tr("Kortkommandon")}
          </h2>
          <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>
        <div className="grid gap-x-10 gap-y-6 px-6 py-5 sm:grid-cols-2">
          {groups.map((g) => (
            <section key={g.title}>
              <h3 className="mb-2 text-sm font-medium text-ink">{g.title}</h3>
              <dl className="space-y-1.5 text-sm">
                {g.rows.map(([keys, label]) => (
                  <div key={keys.join("+") + label} className="flex items-center gap-3">
                    <dt className="flex-1 text-ink-2">{label}</dt>
                    <dd className="flex gap-1">
                      {keys.map((k) => (
                        <kbd key={k} className="min-w-6 rounded border border-line bg-subtle px-1.5 py-0.5 text-center font-sans text-xs text-ink-2">
                          {k}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </>,
    document.body,
  );
}
