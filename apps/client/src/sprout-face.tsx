// Draws the Coach's face (sprout-strokes.ts) as SVG lines, easing each stroke toward its
// target every frame. Colours come from CSS variables, so a parent can recolour it
// without a render: --sprout-tree (the tree, brand by default) and --sprout-eye (the
// pupils and mouth, the foreground by default). On the red drop the tree is white.
import { useEffect, useRef, type CSSProperties } from "react";
import { sproutOptions, sproutStrokes, type SproutMood, type SproutPose } from "./sprout-strokes";
export type { SproutMood } from "./sprout-strokes";
import { cn } from "./ui";

const SVG = "http://www.w3.org/2000/svg";
/** On the brand-red drop: a white tree with ink pupils (in both themes). */
export const onBrand = { "--sprout-tree": "#fff", "--sprout-eye": "#202020" } as CSSProperties;

/**
 * The Coach's face. `still` draws one calm frame and stops (a mark beside a title, a pill
 * in the calendar); without it, it breathes, blinks and watches the pointer.
 */
export function Sprout({ mood = "idle", size, still = false, className, style }: { mood?: SproutMood; size: number; still?: boolean; className?: string; style?: CSSProperties }) {
  const svg = useRef<SVGSVGElement>(null);
  const pose = useRef<SproutPose>({ mood, since: 0, poke: -9, gaze: { x: 0, y: 0 }, seed: Math.random() * 2, still: false });
  if (pose.current.mood !== mood) pose.current = { ...pose.current, mood, since: performance.now() / 1000 };
  // A still face redraws only when its mood changes; a live one reads the mood every frame.
  const stillMood = still ? mood : null;

  useEffect(() => {
    const root = svg.current;
    if (!root) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const opt = sproutOptions(size);
    let current: { y: number; a: number; b: number; o: number; w: number }[] = [];
    const lines: SVGLineElement[] = [];
    let frame = 0, last = performance.now() / 1000;
    const draw = () => {
      const t = performance.now() / 1000, dt = Math.min(.05, t - last);
      last = t;
      pose.current.still = still || motion.matches;
      const target = sproutStrokes(pose.current, opt, t);
      // Reduced motion: jump to each shape instead of easing (and the shapes themselves hold still).
      const ease = still || motion.matches || !current.length ? 1 : 1 - Math.exp(-dt * 12);
      target.forEach((stroke, i) => {
        const to = { y: stroke.y, a: stroke.a, b: stroke.b, o: stroke.o, w: stroke.w ?? opt.sw };
        const c = current[i] ??= { ...to };
        for (const key of ["y", "a", "b", "o", "w"] as const) c[key] += (to[key] - c[key]) * ease;
        let line = lines[i];
        if (!line) {
          line = lines[i] = document.createElementNS(SVG, "line");
          line.setAttribute("stroke-linecap", "round");
          root.appendChild(line);
        }
        line.style.stroke = stroke.ink ? "var(--sprout-eye, var(--color-foreground))" : "var(--sprout-tree, var(--color-brand))";
        line.setAttribute("x1", c.a.toFixed(2)); line.setAttribute("x2", Math.max(c.a, c.b).toFixed(2));
        line.setAttribute("y1", c.y.toFixed(2)); line.setAttribute("y2", c.y.toFixed(2));
        line.setAttribute("stroke-width", c.w.toFixed(2)); line.setAttribute("opacity", Math.max(0, Math.min(1, c.o)).toFixed(2));
      });
      if (!still) frame = requestAnimationFrame(draw);
    };
    if (still) { draw(); return () => root.replaceChildren(); }
    // It watches the pointer: the pupils follow it.
    const look = (event: PointerEvent) => {
      const box = root.getBoundingClientRect();
      if (!box.width) return;
      pose.current.gaze = { x: Math.max(-1, Math.min(1, (event.clientX - box.left - box.width / 2) / 260)), y: Math.max(-1, Math.min(1, (event.clientY - box.top - box.height / 2) / 200)) };
    };
    window.addEventListener("pointermove", look, { passive: true });
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("pointermove", look); root.replaceChildren(); };
  }, [size, still, stillMood]);

  return <svg ref={svg} aria-hidden="true" viewBox="0 0 100 100" width={size} height={size} className={cn("pointer-events-none shrink-0 overflow-visible", className)}
    // Explicit: the shell sizes icons (svg) inside buttons and bars.
    style={{ width: size, height: size, ...style }} />;
}
