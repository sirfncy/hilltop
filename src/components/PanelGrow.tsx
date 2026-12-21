"use client";

import { useEffect } from "react";

/**
 * När man klickar på ett ärende växer en ruta ut från kortet till sidopanelen som öppnas,
 * så att man ser varifrån panelen kom. Helt kosmetiskt: finns ingen panel händer inget.
 */
export function PanelGrow() {
  useEffect(() => {
    let from: DOMRect | null = null;
    let at = 0;
    const onClick = (e: MouseEvent) => {
      const card = e.target instanceof Element ? e.target.closest("[data-drag-id], [data-task-nav]") : null;
      from = card ? card.getBoundingClientRect() : null;
      at = performance.now();
    };
    const grow = (panel: HTMLElement) => {
      if (!from || performance.now() - at > 1500 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const start = from;
      from = null;
      const width = panel.offsetWidth;
      const box = document.createElement("div");
      box.className = "panel-grow";
      box.setAttribute("aria-hidden", "true");
      document.body.append(box);
      const frames = [
        { left: `${start.left}px`, top: `${start.top}px`, width: `${start.width}px`, height: `${start.height}px`, opacity: 1, borderRadius: "10px" },
        { left: `${window.innerWidth - width}px`, top: "0px", width: `${width}px`, height: `${window.innerHeight}px`, opacity: 0.85, borderRadius: "0px", offset: 0.8 },
        { left: `${window.innerWidth - width}px`, top: "0px", width: `${width}px`, height: `${window.innerHeight}px`, opacity: 0, borderRadius: "0px" },
      ];
      box.animate(frames, { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }).finished.finally(() => box.remove());
    };
    // Panelen läggs sist i body (portal): håll utkik efter att en ny dyker upp
    const observer = new MutationObserver((records) => {
      if (!from) return;
      for (const r of records) {
        for (const node of r.addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          const panel = node.matches(".slideover") ? node : node.querySelector<HTMLElement>(".slideover");
          if (panel) return grow(panel);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("click", onClick, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("click", onClick, true);
    };
  }, []);
  return null;
}
