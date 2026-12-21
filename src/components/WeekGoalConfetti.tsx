"use client";

import { useEffect } from "react";
import { getWeekGoalStatus } from "@/lib/actions/weekGoal";
import { reloadIfStaleVersion } from "@/lib/staleVersion";
import { TIME_SAVED_EVENT } from "@/lib/timeSaved";

const storageKey = (week: string, scope: string) => `hilltop-veckomal-${scope}${week}`;

function celebrated(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function setCelebrated(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch {
    /* privat läge – då kan konfettin visas igen */
  }
}

/**
 * Konfettiregn över hela skärmen när du har registrerat all tid för veckan (målet i inställningarna,
 * minus röda dagar och godkänd frånvaro). Lyssnar på att tid sparas, var i appen det än görs, och
 * visas en gång per vecka. Går du under målet igen (t.ex. tar bort tid) kan den visas igen nästa gång.
 */
export function WeekGoalConfetti({ scope = "" }: { /** Eget minne för "redan firat", t.ex. skrivbordsappens lilla fönster: där ska konfettin synas även om huvudfönstret (som kan vara gömt) redan har firat */ scope?: string }) {
  useEffect(() => {
    let busy = false;
    let again: Event | null = null; // sparades något medan en koll pågick körs den en gång till efteråt
    const onSaved = async (e: Event) => {
      if (busy) {
        again = e;
        return;
      }
      busy = true;
      try {
        const status = await getWeekGoalStatus((e as CustomEvent<{ date?: string }>).detail?.date);
        const key = storageKey(status.week, scope);
        if (status.target <= 0 || status.total < status.target) {
          setCelebrated(key, false);
          return;
        }
        if (celebrated(key)) return;
        setCelebrated(key, true);
        rainConfetti();
      } catch (err) {
        reloadIfStaleVersion(err);
      } finally {
        busy = false;
        if (again) {
          const next = again;
          again = null;
          void onSaved(next);
        }
      }
    };
    window.addEventListener(TIME_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(TIME_SAVED_EVENT, onSaved);
  }, [scope]);

  return null;
}

/** Färgerna tas från appens egna tokens i globals.css. */
const COLOR_TOKENS = [
  "--color-primary",
  "--color-leaf-700",
  "--color-leaf-900",
  "--color-sun-700",
  "--color-success",
  "--color-focus",
  "--color-epic-pink-dot",
  "--color-epic-orange-dot",
  "--color-epic-purple-dot",
];

type Piece = {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  tilt: number;
  vtilt: number;
  sway: number;
  color: string;
  round: boolean;
};

/** Ritar konfetti som regnar ner över hela fönstret i några sekunder och tar sedan bort sig själv. */
function rainConfetti() {
  if (typeof window === "undefined") return;

  const root = getComputedStyle(document.documentElement);
  const colors = COLOR_TOKENS.map((t) => root.getPropertyValue(t).trim()).filter(Boolean);
  if (!colors.length) return;

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0;
  let height = 0;
  const resize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);

  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  const count = Math.round(Math.min(320, Math.max(140, width / 5)));
  // Bitarna startar ovanför fönstret på olika höjd, så att de regnar in under en stund i stället för i en klump
  const pieces: Piece[] = Array.from({ length: count }, () => ({
    x: rand(0, width),
    y: rand(-height * 0.9, -20),
    w: rand(6, 11),
    h: rand(9, 16),
    vx: rand(-0.6, 0.6),
    vy: rand(2.2, 4.2),
    rot: rand(0, Math.PI * 2),
    vrot: rand(-0.12, 0.12),
    tilt: rand(0, Math.PI * 2),
    vtilt: rand(0.05, 0.14),
    sway: rand(0.6, 1.6),
    color: colors[Math.floor(Math.random() * colors.length)],
    round: Math.random() < 0.2,
  }));

  const start = performance.now();
  const DURATION = 6000; // längsta tiden innan allt tas bort, även om någon bit hänger kvar
  let last = start;
  let frame = 0;

  const draw = (now: number) => {
    const dt = Math.min(2.5, (now - last) / 16.67); // jämn fart oavsett skärmens bildfrekvens
    last = now;
    ctx.clearRect(0, 0, width, height);
    const fadeOut = Math.max(0, Math.min(1, (DURATION - (now - start)) / 800));
    let visible = 0;
    for (const p of pieces) {
      p.tilt += p.vtilt * dt;
      p.rot += p.vrot * dt;
      p.vy = Math.min(p.vy + 0.035 * dt, 6);
      p.x += (p.vx + Math.sin(p.tilt) * p.sway) * dt;
      p.y += p.vy * dt;
      if (p.y > height + 20) continue;
      visible++;
      if (p.y < -20) continue;
      ctx.save();
      ctx.globalAlpha = fadeOut;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      // Bitarna "vänder sig" i luften: bredden krymper och växer
      ctx.scale(Math.cos(p.tilt), 1);
      ctx.fillStyle = p.color;
      if (p.round) {
        ctx.beginPath();
        ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
    if (visible > 0 && now - start < DURATION) {
      frame = requestAnimationFrame(draw);
    } else {
      cleanup();
    }
  };

  const cleanup = () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", resize);
    canvas.remove();
  };

  frame = requestAnimationFrame(draw);
}
