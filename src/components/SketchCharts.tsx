import { useId } from "react";

/**
 * Handritade platshållardiagram – visas innan det finns riktig data.
 * Linjerna "darrar" lite som en blyertsskiss. Slumpen är seedad så att server och klient ritar exakt samma sak.
 */

type Pt = [number, number];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n: number) => n.toFixed(1);

/** Mjuk kurva genom punkterna (Catmull-Rom → Bézier). */
function smooth(pts: Pt[]) {
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return d;
}

/** En cirkel dragen för hand: lite ojämn radie och ändarna går en bit förbi varandra. */
function sketchCircle(cx: number, cy: number, r: number, rand: () => number, amp = 1.4) {
  const start = rand() * Math.PI * 2;
  const sweep = Math.PI * 2 + 0.25 + rand() * 0.25;
  const n = 18;
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (sweep * i) / n;
    const rr = r + (rand() - 0.5) * 2 * amp;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  return smooth(pts);
}

/** Rak linje dragen för hand: svag båge och lite överdrag i ändarna. */
function sketchLine(a: Pt, b: Pt, rand: () => number, amp = 1) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const over = 1 + rand() * 2;
  const s: Pt = [a[0] - ux * over + (rand() - 0.5) * amp, a[1] - uy * over + (rand() - 0.5) * amp];
  const e: Pt = [b[0] + ux * over + (rand() - 0.5) * amp, b[1] + uy * over + (rand() - 0.5) * amp];
  const bend = (rand() - 0.5) * 2 * amp;
  const m: Pt = [(s[0] + e[0]) / 2 - uy * bend, (s[1] + e[1]) / 2 + ux * bend];
  return `M${f(s[0])},${f(s[1])} Q${f(m[0])},${f(m[1])} ${f(e[0])},${f(e[1])}`;
}

/** Tårtbit av en ring – används som yta för skrafferingen. */
function ringSector(cx: number, cy: number, r1: number, r2: number, a0: number, a1: number) {
  const p = (r: number, a: number) => `${f(cx + r * Math.cos(a))},${f(cy + r * Math.sin(a))}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r2, a0)} A${r2},${r2} 0 ${large} 1 ${p(r2, a1)} L${p(r1, a1)} A${r1},${r1} 0 ${large} 0 ${p(r1, a0)} Z`;
}

function useSafeId(prefix: string) {
  return prefix + useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

/** Skraffering: snedställda streck, tätare för "mörkare" ytor. */
function Hatch({ id, gap, angle }: { id: string; gap: number; angle: number }) {
  return (
    <pattern id={id} width={gap} height={gap} patternUnits="userSpaceOnUse" patternTransform={`rotate(${angle})`}>
      <line x1="0" y1="0" x2="0" y2={gap} className="stroke-primary/50" strokeWidth="1.1" strokeLinecap="round" />
    </pattern>
  );
}

const PENCIL = "fill-none stroke-ink-2/55";

/** Ringdiagram som skiss. `parts` är andelar (summeras till 1); första biten är tätast skrafferad. */
export function SketchDonut({ parts, seed = 1 }: { parts: number[]; seed?: number }) {
  const id = useSafeId("sk");
  const rand = rng(seed);
  const cx = 60;
  const cy = 60;
  const outer = 50;
  const inner = 30;
  const gaps = [3, 5, 8, 12];
  const turn = (n: number) => -Math.PI / 2 + n * Math.PI * 2;
  const sectors = parts.map((share, i) => {
    const before = parts.slice(0, i).reduce((s, x) => s + x, 0);
    return { a0: turn(before), a1: turn(before + share), i };
  });
  return (
    <svg viewBox="0 0 120 120" className="size-32 shrink-0 overflow-visible" aria-hidden>
      <defs>
        {gaps.map((g, i) => (
          <Hatch key={g} id={`${id}-${i}`} gap={g} angle={35 + i * 30} />
        ))}
      </defs>
      <g>
        {sectors.map((s) =>
          s.i < gaps.length ? (
            <path key={s.i} d={ringSector(cx, cy, inner + 2.5, outer - 2.5, s.a0 + 0.05, s.a1 - 0.05)} fill={`url(#${id}-${s.i})`} />
          ) : null,
        )}
      </g>
      <g className={PENCIL} strokeWidth="1.2" strokeLinecap="round">
        <path d={sketchCircle(cx, cy, outer, rand)} />
        <path d={sketchCircle(cx, cy, outer, rand, 1.8)} opacity="0.5" />
        <path d={sketchCircle(cx, cy, inner, rand)} />
        <path d={sketchCircle(cx, cy, inner, rand, 1.2)} opacity="0.5" />
        {sectors.length > 1 &&
          sectors.map((s) => (
            <path
              key={s.i}
              d={sketchLine(
                [cx + inner * Math.cos(s.a0), cy + inner * Math.sin(s.a0)],
                [cx + outer * Math.cos(s.a0), cy + outer * Math.sin(s.a0)],
                rand,
                0.8,
              )}
            />
          ))}
      </g>
    </svg>
  );
}

/** Stapeldiagram som skiss. `heights` är 0–1; sista stapeln skrafferas tätast (som "den här veckan"). */
export function SketchBars({ heights, seed = 7 }: { heights: number[]; seed?: number }) {
  const id = useSafeId("sb");
  const rand = rng(seed);
  const w = 170;
  const h = 96;
  const gap = 12;
  const bw = (w - gap * (heights.length - 1)) / heights.length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-24 w-full overflow-visible" aria-hidden>
      <defs>
        <Hatch id={`${id}-soft`} gap={7} angle={40} />
        <Hatch id={`${id}-dense`} gap={3.5} angle={40} />
      </defs>
      {heights.map((v, i) => {
        const x0 = i * (bw + gap);
        const x1 = x0 + bw;
        const top = h - Math.max(0.08, v) * h * 0.9;
        const last = i === heights.length - 1;
        return (
          <g key={i}>
            <rect x={x0 + 2} y={top + 2} width={bw - 4} height={h - top - 2} fill={`url(#${id}-${last ? "dense" : "soft"})`} />
            <g className={PENCIL} strokeWidth="1.2" strokeLinecap="round">
              <path d={sketchLine([x0, h], [x0, top], rand)} />
              <path d={sketchLine([x0, top], [x1, top], rand)} />
              <path d={sketchLine([x1, top], [x1, h], rand)} />
            </g>
          </g>
        );
      })}
      <path
        d={sketchLine([0, h], [w, h], rand, 1.2)}
        className={PENCIL}
        strokeWidth="1.4"
        strokeLinecap="round"
       
      />
    </svg>
  );
}
