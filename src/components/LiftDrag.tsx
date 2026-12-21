"use client";

import { useEffect } from "react";

/**
 * Dra och släpp med "lyft": det man drar blir ett lätt tiltat kort med skugga som följer pekaren.
 *
 * Allt som har draggable i appen (ärenden på brädet, i backloggen, prospekt …) går via den här i stället
 * för webbläsarens inbyggda dragning. Den skickar samma händelser (dragstart, dragover, drop, dragend),
 * så sidornas egen logik är orörd. Två skäl:
 * - utseendet: den inbyggda dragbilden går varken att tilta eller animera
 * - skrivbordsappen: där fångar appfönstret den inbyggda dragningen, så det gick inte att dra alls
 * Pekskärm lämnas åt webbläsaren.
 */
export function LiftDrag() {
  useEffect(() => install(), []);
  return null;
}

/** Härifrån startar ingen dragning: reglage inne i en rad eller ett kort ska gå att klicka på. */
const INTERACTIVE = 'button, a, input, select, textarea, [contenteditable="true"], [data-no-drag]';
const THRESHOLD = 5;
const EDGE = 56;
const SPEED = 14;

type Drag = {
  source: HTMLElement;
  data: DataTransfer;
  ghost: HTMLElement;
  startX: number;
  startY: number;
  x: number;
  y: number;
  origin: DOMRect;
  over: Element | null;
  accepted: boolean;
  dirty: boolean;
  frame: number;
  /** Kopians läge (förskjutning från start) och senaste läge där det gick att släppa */
  gx: number;
  gy: number;
  ax: number;
  ay: number;
};

/** Gummiband: ju längre förbi kanten man drar, desto mindre följer kortet med. */
const rubber = (d: number) => (Math.sign(d) * (Math.abs(d) * 0.55 * 360)) / (360 + 0.55 * Math.abs(d));

function install() {
  let pending: { source: HTMLElement; x: number; y: number } | null = null;
  let drag: Drag | null = null;
  let touch = false;

  const fire = (target: Element, type: string, d: Drag, related?: Element | null) => {
    const event = new DragEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: d.x,
      clientY: d.y,
      dataTransfer: d.data,
      relatedTarget: related ?? null,
    });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  /**
   * Kopian glider efter pekaren. Över en yta som tar emot släppet följer den med helt; utanför
   * (förbi kanten) håller den emot som ett gummiband från senaste stället där det gick att släppa.
   */
  const moveGhost = (d: Drag) => {
    const px = d.x - d.startX;
    const py = d.y - d.startY;
    if (d.accepted) {
      d.ax = px;
      d.ay = py;
    }
    const tx = d.accepted ? px : d.ax + rubber(px - d.ax);
    const ty = d.accepted ? py : d.ay + rubber(py - d.ay);
    d.gx += (tx - d.gx) * 0.4;
    d.gy += (ty - d.gy) * 0.4;
    d.ghost.style.transform = `translate3d(${d.gx}px, ${d.gy}px, 0)`;
  };

  /** Vad pekaren är över just nu, och om det tar emot ett släpp. */
  const hitTest = (d: Drag) => {
    const target = document.elementFromPoint(d.x, d.y);
    if (target !== d.over) {
      if (d.over?.isConnected) fire(d.over, "dragleave", d, target);
      if (target) fire(target, "dragenter", d, d.over);
      d.over = target;
    }
    d.accepted = target ? fire(target, "dragover", d) : false;
  };

  /** Rullar närmaste rullbara yta när pekaren är vid dess kant. */
  const autoScroll = (d: Drag) => {
    let el = document.elementFromPoint(d.x, d.y);
    while (el && el !== document.documentElement && el !== document.body) {
      const style = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        if (d.y < r.top + EDGE && el.scrollTop > 0) return ((el.scrollTop -= SPEED), true);
        if (d.y > r.bottom - EDGE && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return ((el.scrollTop += SPEED), true);
      }
      if (/(auto|scroll)/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1) {
        if (d.x < r.left + EDGE && el.scrollLeft > 0) return ((el.scrollLeft -= SPEED), true);
        if (d.x > r.right - EDGE && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return ((el.scrollLeft += SPEED), true);
      }
      el = el.parentElement;
    }
    const page = document.scrollingElement;
    if (!page) return false;
    if (d.y < EDGE && page.scrollTop > 0) return ((page.scrollTop -= SPEED), true);
    if (d.y > window.innerHeight - EDGE && page.scrollTop + window.innerHeight < page.scrollHeight - 1) return ((page.scrollTop += SPEED), true);
    return false;
  };

  const loop = () => {
    const d = drag;
    if (!d) return;
    const scrolled = autoScroll(d);
    if (d.dirty || scrolled) {
      d.dirty = false;
      hitTest(d);
    }
    moveGhost(d);
    d.frame = requestAnimationFrame(loop);
  };

  const start = (source: HTMLElement, x: number, y: number, startX: number, startY: number) => {
    const origin = source.getBoundingClientRect();
    // Kopian tas innan sidan hinner tona ner originalet
    const copy = source.cloneNode(true) as HTMLElement;
    copy.removeAttribute("id");
    copy.removeAttribute("draggable");
    const card = document.createElement("div");
    card.className = "drag-ghost-card";
    // Breda rader tiltas mindre än smala kort, så att kanterna lyfter ungefär lika mycket
    card.style.setProperty("--tilt", `${Math.min(2.5, 700 / Math.max(origin.width, 1)).toFixed(2)}deg`);
    card.append(copy);
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    Object.assign(ghost.style, { left: `${origin.left}px`, top: `${origin.top}px`, width: `${origin.width}px`, height: `${origin.height}px` });
    ghost.append(card);

    const d: Drag = { source, data: new DataTransfer(), ghost, startX, startY, x, y, origin, over: null, accepted: true, dirty: true, frame: 0, gx: 0, gy: 0, ax: 0, ay: 0 };
    if (fire(source, "dragstart", d)) return; // sidan sa nej
    drag = d;
    document.body.append(ghost);
    document.documentElement.classList.add("lift-dragging");
    // Luckan där kortet kan släppas får kortets höjd, och originalet märks ut (se .drop-gap)
    document.documentElement.style.setProperty("--drag-h", `${origin.height}px`);
    source.dataset.dragging = "true";
    window.getSelection()?.removeAllRanges();
    d.frame = requestAnimationFrame(loop);
  };

  /** Kortet landar: på sin nya plats om släppet togs emot, annars tillbaka där det låg. */
  const settle = (d: Drag, dropped: boolean) => {
    const id = d.data.getData("text/plain");
    const land = () => {
      const landed = dropped && id ? document.querySelector(`[data-drag-id="${CSS.escape(id)}"]`) : null;
      const to = landed?.getBoundingClientRect() ?? (dropped ? null : d.source.isConnected ? d.source.getBoundingClientRect() : d.origin);
      d.ghost.dataset.settling = "true";
      if (to) d.ghost.style.transform = `translate3d(${to.left - d.origin.left}px, ${to.top - d.origin.top}px, 0)`;
      d.ghost.style.opacity = "0";
      setTimeout(() => d.ghost.remove(), 240);
      // När kortet har landat pulserar dess kant två gånger (.drop-pulse i globals.css). Pulsen ritas i ett
      // eget lager över sidan, så att varken kolumner eller listramar klipper den.
      if (landed) {
        setTimeout(() => {
          if (!landed.isConnected) return;
          const r = landed.getBoundingClientRect();
          const ring = document.createElement("div");
          ring.className = "drop-pulse";
          ring.setAttribute("aria-hidden", "true");
          const radius = parseFloat(getComputedStyle(landed).borderTopLeftRadius) || 8;
          Object.assign(ring.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: `${radius}px` });
          ring.addEventListener("animationend", () => ring.remove(), { once: true });
          setTimeout(() => ring.remove(), 2000);
          document.body.append(ring);
        }, 160);
      }
    };
    // Två bildrutor: då har sidan hunnit rita kortet på sin nya plats
    requestAnimationFrame(() => requestAnimationFrame(land));
  };

  const finish = (drop: boolean) => {
    const d = drag;
    if (!d) return;
    drag = null;
    cancelAnimationFrame(d.frame);
    let dropped = false;
    if (drop) {
      hitTest(d);
      if (d.accepted && d.over) {
        fire(d.over, "drop", d);
        dropped = true;
      }
    }
    if (!dropped && d.over?.isConnected) fire(d.over, "dragleave", d);
    if (d.source.isConnected) fire(d.source, "dragend", d);
    document.documentElement.classList.remove("lift-dragging");
    document.documentElement.style.removeProperty("--drag-h");
    delete d.source.dataset.dragging;
    settle(d, dropped);
    // Släppet ska inte också räknas som ett klick (som öppnar ärendet)
    const swallow = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
  };

  const onDown = (e: PointerEvent) => {
    touch = e.pointerType === "touch";
    pending = null;
    if (touch || e.button !== 0 || drag || !(e.target instanceof Element)) return;
    const source = e.target.closest<HTMLElement>("[draggable]");
    if (!source || source.getAttribute("draggable") !== "true") return;
    const inner = e.target.closest(INTERACTIVE);
    if (inner && inner !== source && source.contains(inner)) return;
    pending = { source, x: e.clientX, y: e.clientY };
  };

  const onMove = (e: PointerEvent) => {
    if (drag) {
      // Knappen släpptes utan att vi fick veta det (över en systemruta eller utanför fönstret): avbryt
      if (!(e.buttons & 1)) return finish(false);
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.dirty = true;
      return;
    }
    if (!pending) return;
    if (!(e.buttons & 1)) {
      pending = null;
      return;
    }
    if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) < THRESHOLD) return;
    const p = pending;
    pending = null;
    if (p.source.isConnected) start(p.source, e.clientX, e.clientY, p.x, p.y);
  };

  const onUp = () => {
    pending = null;
    finish(true);
  };
  const onCancel = () => {
    pending = null;
    finish(false);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    finish(false);
  };
  /** Webbläsarens egen dragning stängs av för det vi sköter själva (inte på pekskärm). */
  const onNativeDrag = (e: DragEvent) => {
    if (!e.isTrusted || touch || !(e.target instanceof Element)) return;
    if (!e.target.closest('[draggable="true"]')) return;
    e.preventDefault();
    e.stopPropagation();
  };

  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  window.addEventListener("blur", onCancel);
  window.addEventListener("keydown", onKey, true);
  document.addEventListener("dragstart", onNativeDrag, true);
  return () => {
    finish(false);
    window.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("blur", onCancel);
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("dragstart", onNativeDrag, true);
  };
}
