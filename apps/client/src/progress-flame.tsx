// The streak flame, in the badges' sliced-ink look: one front flame whose side tip stands
// apart from the main tip, and one small flame behind, rising in the gap between them.
// The front breathes slowly, the small one flickers faster, the lines drift up.
//   unlit  today has nothing yet: the front flame's outline, dotted and still
//   lit    ink
//   hot    7+ days: the small flame turns brand red (the whole flame at small sizes)
//   gold   30+ days: gold leaf
// Prototypes: .scratch/gamification (flame-notch.html, variant A without the cut-out core).
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "./ui";

export type FlameState = "unlit" | "lit" | "hot" | "gold";

/** Today not counted yet → unlit; then by streak length. */
export const flameState = (streak: { current: number; today: boolean }): FlameState =>
  !streak.today ? "unlit" : streak.current >= 30 ? "gold" : streak.current >= 7 ? "hot" : "lit";

const f = (n: number) => n.toFixed(2);
type Point = [number, number];

/** The front flame: main tip, a side tip on the left, the notch between them. Same commands per keyframe. */
function front({ tip, side, notch }: { tip: Point; side: Point; notch: Point }) {
  const [tx, ty] = tip, [sx, sy] = side, [nx, ny] = notch;
  return `M${f(tx)} ${f(ty)} C${f(tx + 8)} 22 76 34 76 58 C76 78 64 94 50 94 C36 94 24 80 24 62`
    + ` C24 48 ${f(sx - 4)} ${f(sy + 12)} ${f(sx)} ${f(sy)}`
    + ` C${f(sx + 5)} ${f(sy + 10)} ${f(nx - 3)} ${f(ny - 4)} ${f(nx)} ${f(ny)}`
    + ` C${f(nx - 1)} ${f(ny - 16)} ${f(tx - 5)} ${f(ty + 16)} ${f(tx)} ${f(ty)} Z`;
}

/** The small flame in the gap: a plain teardrop. */
function small({ cx, by, h, w, lean }: { cx: number; by: number; h: number; w: number; lean: number }) {
  const tx = cx + lean, ty = by - h;
  return `M${f(tx)} ${f(ty)} C${f(tx + 3)} ${f(ty + h * .3)} ${f(cx + w / 2)} ${f(by - h * .45)} ${f(cx + w / 2)} ${f(by - h * .2)}`
    + ` C${f(cx + w / 2)} ${f(by)} ${f(cx - w / 2)} ${f(by)} ${f(cx - w / 2)} ${f(by - h * .2)}`
    + ` C${f(cx - w / 2)} ${f(by - h * .45)} ${f(tx - 3)} ${f(ty + h * .3)} ${f(tx)} ${f(ty)} Z`;
}

// Three breaths each; the loop returns to the first.
const FRONT = [
  front({ tip: [55, 6], side: [30, 30], notch: [43, 52] }),
  front({ tip: [57, 7], side: [29, 28], notch: [43, 54] }),
  front({ tip: [53, 6], side: [31, 32], notch: [44, 51] }),
];
const SMALL = [
  small({ cx: 40, by: 72, h: 46, w: 20, lean: 0 }),
  small({ cx: 40, by: 72, h: 51, w: 19, lean: 2 }),
  small({ cx: 40, by: 72, h: 43, w: 20, lean: -2 }),
];
const loop = (keys: string[]) => [...keys, keys[0]].join(";");
const EASE = ".45 0 .55 1;.45 0 .55 1;.45 0 .55 1";

function Morph({ keys, dur }: { keys: string[]; dur: number }) {
  return <animate attributeName="d" dur={`${dur}s`} repeatCount="indefinite" calcMode="spline" keyTimes="0;.33;.66;1" keySplines={EASE} values={loop(keys)} />;
}

/** Horizontal lines, heavier toward the base, drifting up one gap per `drift` seconds. */
function Lines({ gap, weight, fill, drift, animate }: { gap: number; weight: number; fill: string; drift: number; animate: boolean }) {
  const rows: { y: number; h: number }[] = [];
  for (let y = -gap; y <= 100 + gap; y += gap) rows.push({ y, h: weight * (0.55 + 1.2 * Math.max(0, y - 6) / 88) });
  return <g fill={fill}>
    {rows.map(({ y, h }) => <rect key={y} x={0} y={y - h / 2} width={100} height={h} />)}
    {animate && <animateTransform attributeName="transform" type="translate" from="0 0" to={`0 ${-gap}`} dur={`${drift}s`} repeatCount="indefinite" />}
  </g>;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return reduced;
}

export function StreakFlame({ state, size = 16, className }: { state: FlameState; size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  const animate = !useReducedMotion() && state !== "unlit";
  // Ignite: when today first counts while the flame is on screen, it grows in once.
  const before = useRef(state);
  const [igniting, setIgniting] = useState(false);
  useEffect(() => {
    if (before.current === "unlit" && state !== "unlit") setIgniting(true);
    before.current = state;
  }, [state]);

  if (state === "unlit") {
    return <svg viewBox="0 0 100 100" width={size} height={size} style={{ width: size, height: size }} aria-hidden className={className}>
      <path d={FRONT[0]} fill="none" stroke="var(--color-muted-foreground)" strokeWidth={size <= 24 ? 7 : 2.2} strokeLinecap="round" strokeLinejoin="round"
        strokeDasharray={size <= 24 ? "0.5 11" : "0.5 3.6"} />
    </svg>;
  }

  // Below 40px the lines blur to grey: small sizes (the Today chip, the profile card) are solid ink.
  const solid = size < 40;
  const gold = state === "gold";
  // The small flame is too small to carry the red below 40px, so there the whole flame turns red.
  const ink = gold ? `url(#${id}-gold)` : solid && state === "hot" ? "var(--color-brand)" : "var(--color-foreground)";
  const behind = state === "hot" ? "var(--color-brand)" : ink;
  return <svg viewBox="0 0 100 100" width={size} height={size} style={{ width: size, height: size }} aria-hidden onAnimationEnd={() => setIgniting(false)}
    className={cn(igniting && "motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:fade-in-0 motion-safe:duration-700", className)}>
    <defs>
      {gold && (
        // Darker than the badges' leaf so it holds on a light surface.
        <linearGradient id={`${id}-gold`} gradientUnits="userSpaceOnUse" x1="20" y1="5" x2="80" y2="100">
          <stop offset="0" style={{ stopColor: "var(--color-badge-gold-3)" }} />
          <stop offset="0.45" style={{ stopColor: "var(--color-badge-gold-1)" }} />
          <stop offset="1" style={{ stopColor: "var(--color-badge-gold-3)" }} />
        </linearGradient>
      )}
      <clipPath id={`${id}-small`}><path d={SMALL[0]}>{animate && <Morph keys={SMALL} dur={1.7} />}</path></clipPath>
      <clipPath id={`${id}-front`}><path d={FRONT[0]}>{animate && <Morph keys={FRONT} dur={3} />}</path></clipPath>
      {/* The front flame plus a margin, cut out of the small one: a thin gap on any surface. */}
      <mask id={`${id}-gap`} maskUnits="userSpaceOnUse" x={-10} y={-10} width={120} height={120}>
        <rect x={-10} y={-10} width={120} height={120} fill="#fff" />
        <path d={FRONT[0]} fill="#000" stroke="#000" strokeWidth={solid ? 7 : 3.6} strokeLinejoin="round">{animate && <Morph keys={FRONT} dur={3} />}</path>
      </mask>
    </defs>
    <g mask={`url(#${id}-gap)`}><g clipPath={`url(#${id}-small)`}>
      {solid ? <rect width={100} height={100} fill={behind} /> : <Lines gap={2.9} weight={1.05} fill={behind} drift={0.9} animate={animate} />}
    </g></g>
    <g clipPath={`url(#${id}-front)`}>
      {solid ? <rect width={100} height={100} fill={ink} /> : <Lines gap={3.1} weight={1.3} fill={ink} drift={1.4} animate={animate} />}
    </g>
  </svg>;
}
