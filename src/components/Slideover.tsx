"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";

const EXIT_MS = 160;

/**
 * Ger en panel en mjuk ut-animation. `close` spelar upp animationen och anropar sedan `onClose`
 * (som tar bort panelen). Använd `close` överallt i panelen i stället för `onClose` direkt.
 */
export function useSlideoverClose(onClose: () => void) {
  const [closing, setClosing] = useState(false);
  const done = useRef(false);
  const close = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setClosing(true);
    window.setTimeout(onClose, EXIT_MS);
  }, [onClose]);
  return { close, closing };
}

const noop = () => () => {};

/**
 * Gemensam slideover: mörkläggning, panel från höger, Esc, fokus och samma in-/ut-animation överallt.
 * Renderas direkt i <body> så att den alltid hamnar ovanför den flytande verktygsraden nere till höger
 * (innehållsytan har en egen staplingsnivå som annars håller panelen under raden).
 */
export function Slideover(props: SlideoverProps) {
  // Bara i webbläsaren – på servern finns ingen <body> att lägga panelen i
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return mounted ? createPortal(<SlideoverPanel {...props} />, document.body) : null;
}

type SlideoverProps = {
  /** Den animerade `close` från `useSlideoverClose` */
  onClose: () => void;
  closing: boolean;
  label?: string;
  labelledBy?: string;
  width?: number;
  /** Om panelen behöver komma åt sin egen DOM (t.ex. för att sätta fokus) */
  panelRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
};

function SlideoverPanel({
  onClose,
  closing,
  label,
  labelledBy,
  width = 460,
  panelRef,
  children,
}: SlideoverProps) {
  const own = useRef<HTMLElement>(null);
  const panel = panelRef ?? own;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  // Fokus stannar i panelen och går tillbaka till det som öppnade den när panelen stängs
  useFocusTrap(panel, undefined, "container");

  return (
    <>
      <div data-closing={closing || undefined} className="slideover-scrim fixed inset-0 z-40 bg-scrim/10" onClick={onClose} aria-hidden />
      <aside
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        data-closing={closing || undefined}
        style={{ maxWidth: width }}
        className="slideover fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-line bg-surface text-left shadow-2xl outline-none"
      >
        {children}
      </aside>
    </>
  );
}
