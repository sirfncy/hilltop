"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { cropToBlob } from "@/lib/imageCrop";
import { useT } from "./LocaleProvider";

const MAX_ZOOM = 4;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** Zoom där hela bilden ryms i cirkeln (lite marginal för hörnen på breda loggor). */
const logoStart = (img: HTMLImageElement) => (Math.min(img.naturalWidth, img.naturalHeight) / Math.max(img.naturalWidth, img.naturalHeight)) * 0.85;

type View = { zoom: number; x: number; y: number };

/**
 * Runt utsnitt för profilbild/projektikon. Dra (mus/finger) för att flytta, zooma med reglaget, scrollhjulet eller nyp.
 * Tangentbord: pilar flyttar, + och − zoomar, Enter sparar, Escape avbryter.
 * logo: bilden får zoomas ut så att hela loggan ryms i cirkeln (genomskinlig kant), i stället för att alltid fylla den.
 */
export function ImageCropDialog({
  file,
  title,
  onCancel,
  onSave,
  logo = false,
}: {
  file: File;
  title: string;
  logo?: boolean;
  onCancel: () => void;
  onSave: (blob: Blob, ext: string) => Promise<void> | void;
}) {
  const tr = useT();
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [stage, setStage] = useState(288);
  const [view, setView] = useState<View>({ zoom: 1, x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);

  // Läs in bilden lokalt (inget laddas upp förrän man sparar)
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const el = new Image();
    let alive = true;
    el.onload = () => {
      if (!alive) return;
      setImg(el);
      // Loggor börjar utzoomade så att hela loggan syns i cirkeln
      if (logo) setView({ zoom: logoStart(el), x: 0, y: 0 });
    };
    el.onerror = () => alive && setFailed(true);
    el.src = url;
    return () => {
      alive = false;
      URL.revokeObjectURL(url);
    };
  }, [file, logo]);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    // Fokus i rutan direkt, så att piltangenter, +/− och Enter fungerar utan att klicka först
    el.focus({ preventScroll: true });
    const ro = new ResizeObserver(() => setStage(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Bildens storlek i rutan: zoom 1 = bilden täcker precis cirkeln
  const base = img ? stage / Math.min(img.naturalWidth, img.naturalHeight) : 1;
  const minZoom = logo && img ? logoStart(img) * 0.6 : 1;

  const fit = useCallback(
    (v: View): View => {
      if (!img) return v;
      const zoom = clamp(v.zoom, minZoom, MAX_ZOOM);
      const k = (stage / Math.min(img.naturalWidth, img.naturalHeight)) * zoom;
      // Större bild: får inte lämna tomt i cirkeln. Mindre bild (utzoomad logga): får flyttas inom rutan.
      const mx = Math.abs(img.naturalWidth * k - stage) / 2;
      const my = Math.abs(img.naturalHeight * k - stage) / 2;
      return { zoom, x: clamp(v.x, -mx, mx), y: clamp(v.y, -my, my) };
    },
    [img, stage, minZoom],
  );

  /** Zoomar och håller mitten av utsnittet på samma ställe i bilden. */
  const zoomTo = useCallback(
    (zoom: number) =>
      setView((v) => {
        const z = clamp(zoom, minZoom, MAX_ZOOM);
        return fit({ zoom: z, x: (v.x * z) / v.zoom, y: (v.y * z) / v.zoom });
      }),
    [fit, minZoom],
  );

  // Scrollhjul/styrplatta (måste vara en "icke-passiv" lyssnare för att sidan inte ska scrolla)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => {
        const z = clamp(v.zoom * Math.exp(-e.deltaY * 0.002), minZoom, MAX_ZOOM);
        return fit({ zoom: z, x: (v.x * z) / v.zoom, y: (v.y * z) / v.zoom });
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [fit, minZoom]);

  // Håll bilden inom cirkeln även om rutans storlek ändras
  const shown = fit(view);

  const save = useCallback(async () => {
    if (!img || busy) return;
    const k = base * shown.zoom;
    const size = stage / k;
    const area = { x: img.naturalWidth / 2 - (stage / 2 + shown.x) / k, y: img.naturalHeight / 2 - (stage / 2 + shown.y) / k, size };
    setBusy(true);
    try {
      const { blob, ext } = await cropToBlob(img, area);
      await onSave(blob, ext);
    } finally {
      setBusy(false);
    }
  }, [img, busy, base, shown, stage, onSave]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Fångas först, så att en panel bakom (t.ex. Användare) inte också stängs
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  function onPointerDown(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.zoom };
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 1) {
      setView((v) => fit({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }));
    } else if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const p = pinch.current;
      // Halva rörelsen per finger flyttar bilden, avståndet mellan fingrarna zoomar
      setView((v) => {
        const z = clamp((p.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / p.dist, minZoom, MAX_ZOOM);
        return fit({ zoom: z, x: ((v.x + (next.x - prev.x) / 2) * z) / v.zoom, y: ((v.y + (next.y - prev.y) / 2) * z) / v.zoom });
      });
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }

  function onStageKey(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 40 : 10;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setView((v) => fit({ ...v, x: v.x + dx, y: v.y + dy }));
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomTo(view.zoom * 1.15);
    } else if (e.key === "-") {
      e.preventDefault();
      zoomTo(view.zoom / 1.15);
    } else if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-scrim/30" onClick={busy ? undefined : onCancel} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-crop-title"
        className="fixed left-1/2 top-1/2 z-50 flex w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-xl border border-line bg-surface p-5 shadow-float"
      >
        <h2 id="image-crop-title" className="font-display text-base font-medium">
          {title}
        </h2>

        <div
          ref={stageRef}
          tabIndex={0}
          role="application"
          aria-label={tr("Utsnitt. Flytta med piltangenterna, zooma med plus och minus.")}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onStageKey}
          className="relative aspect-square w-full cursor-grab touch-none select-none overflow-hidden rounded-lg bg-subtle outline-none focus-visible:ring-2 focus-visible:ring-focus active:cursor-grabbing"
        >
          {img && (
            // eslint-disable-next-line @next/next/no-img-element -- lokal bild som beskärs
            <img
              src={img.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              style={{ width: img.naturalWidth * base * shown.zoom, height: img.naturalHeight * base * shown.zoom, transform: `translate(calc(-50% + ${shown.x}px), calc(-50% + ${shown.y}px))` }}
            />
          )}
          {!img && !failed && <Loader2 size={18} className="absolute left-1/2 top-1/2 -translate-1/2 animate-spin text-muted" />}
          {failed && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted">{tr("Bilden kunde inte läsas.")}</p>}
          {/* Allt utanför cirkeln tonas ner */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-on-scrim/60"
            style={{ boxShadow: "0 0 0 100vmax color-mix(in srgb, var(--color-scrim) 45%, transparent)" }}
          />
        </div>

        <div className="flex items-center gap-3 text-muted">
          <button type="button" onClick={() => zoomTo(view.zoom / 1.25)} aria-label={tr("Zooma ut")} className="rounded-md p-1 hover:bg-subtle hover:text-ink">
            <ZoomOut size={16} />
          </button>
          <input
            type="range"
            min={minZoom}
            max={MAX_ZOOM}
            step={0.01}
            value={view.zoom}
            onChange={(e) => zoomTo(Number(e.target.value))}
            aria-label={tr("Zoom")}
            disabled={!img}
            className="h-1 min-w-0 flex-1 cursor-pointer accent-primary"
          />
          <button type="button" onClick={() => zoomTo(view.zoom * 1.25)} aria-label={tr("Zooma in")} className="rounded-md p-1 hover:bg-subtle hover:text-ink">
            <ZoomIn size={16} />
          </button>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="rounded-lg px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink">
            {tr("Avbryt")}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!img || busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:bg-disabled disabled:text-disabled-ink"
          >
            {busy && <Loader2 size={14} className="animate-spin" />}
            {tr("Spara")}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
