// The Coach's face: a young bonsai drawn in the logo's language (horizontal strokes
// with round caps, todalo-logo.svg). Every frame is a fixed list of strokes, so a
// change of mood is the same strokes sliding into a new shape. Eyes are gaps in the
// canopy with an ink pupil inside; the pupils carry the expression. Pure: the
// component (sprout.tsx) eases toward these targets and draws them.

export type SproutMood = "idle" | "listen" | "think" | "speak" | "act" | "done";

/** One stroke in a 100×100 box. `w` overrides the stroke width; `ink` draws it in the eye colour. */
export type Stroke = { y: number; a: number; b: number; o: number; w?: number; ink?: boolean };

export type SproutOptions = { sw: number };
/** Below 20px (inline marks) bolder strokes, so the small tree doesn't wash out. */
export const sproutOptions = (px: number): SproutOptions => ({ sw: px < 20 ? 4.6 : 3.4 });

export type SproutPose = { mood: SproutMood; since: number; poke: number; gaze: { x: number; y: number }; seed: number; still: boolean };

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wob = (t: number, s: number) => Math.sin(t * 1.7 + s) * .5 + Math.sin(t * 2.9 + s * 1.3) * .3 + Math.sin(t * 5.3 + s * 2.1) * .2;
const voice = (t: number, i: number) => clamp(.5 + .5 * wob(t * 2.4, i * 1.9), 0, 1) * (.55 + .45 * Math.abs(Math.sin(t * 3.3 + i * .4)));
const blinkAt = (t: number, seed: number) => { const P = 3.6 + seed, ph = (t + seed * 1.7) % P; return ph < .16 ? Math.sin(ph / .16 * Math.PI) : 0; };
const ease = (x: number) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
const hidden = (): Stroke => ({ y: 40, a: 52, b: 52, o: 0 });

/** A row of strokes cut by up to two gaps; always 3 segments, so rows can morph into each other. */
function row(y: number, x0: number, x1: number, gaps: { c: number; w: number }[] = []): Stroke[] {
  const cuts = gaps.filter(g => g.w > 0 && g.c - g.w / 2 > x0 + 1 && g.c + g.w / 2 < x1 - 1).sort((p, q) => p.c - q.c).slice(0, 2);
  const points = [x0, ...cuts.flatMap(g => [g.c - g.w / 2, g.c + g.w / 2]), x1];
  const out: Stroke[] = [];
  for (let i = 0; i < points.length; i += 2) out.push({ y, a: points[i], b: points[i + 1], o: 1 });
  while (out.length < 3) out.push({ ...out[out.length - 1] });
  return out;
}

export const FACE = 52;
/**
 * The logo's bonsai (todalo-logo.svg) at icon density, one row per pair of logo rows:
 * a canopy that widens downward, the branch to the right, the trunk bending down-left,
 * the pot line and the ground. [left, right, break centre?, break width?] in the 100 box.
 */
export const LOGO: [number, number, number?, number?][] = [
  [39, 62, 48, 4], [30, 74, 36, 4], [18, 78], [26, 87], [11, 87, 41, 5], [8, 92, 55, 8],
  [48, 78, 60, 5], [40, 51], [32, 41], [28, 70], [10, 92],
];
/** Rows 0–5 are the canopy; the eyes sit in rows 2–3 and the mouth in row 5. */
export const LOGO_CANOPY = 6, EYES = 2, MOUTH = 5;

/** The strokes at time `t` (seconds): rows × 3, then 3 leaves, then 3 ink strokes (pupils and mouth). */
export function sproutStrokes(pose: SproutPose, opt: SproutOptions, t: number): Stroke[] {
  const { sw } = opt, n = LOGO.length, s = pose.mood, el = t - pose.since;
  let eye = 9, gx = pose.gaze.x, gy = pose.gaze.y, mouth = 0, amp = false, lean = 0, hop = 0, grow = 0, lids = false;
  let blink = pose.still ? 0 : blinkAt(t, pose.seed);
  if (s === "listen") { amp = true; eye += 3; blink = 0; gx *= .3; gy *= .3; }
  if (s === "think") { gx = .9; gy = -.9; blink = 0; }
  if (s === "speak") mouth = 4 + 9 * clamp(wob(t * 4, 2) + .3, 0, 1);
  if (s === "act") { lean = ease(el * 2); eye -= 3; gx = 1; gy = 0; }
  if (s === "done") { mouth = 14; lids = true; grow = ease(el * 1.5); hop = el < 1.2 ? Math.abs(Math.sin(el * 7)) * 4 * (1 - el / 1.2) : 0; }
  if (t - pose.poke < .4) { blink = 1; hop -= 3; }
  const top = 14, step = (86 - top) / (n - 1);
  // `x` anchors the face (eyes, mouth); `l`..`r` is the stroke; `brk` is one of the logo's breaks.
  // The canopy moves as one: sway (less toward the trunk), the lean while acting, the hop, the voice.
  const lines = LOGO.map(([l, r, c, w], i) => {
    const y = top + step * i, v = i / (n - 1), brk = c ? { c, w: w! } : undefined;
    if (i >= LOGO_CANOPY) return { y, x: FACE, l, r, brk };
    const dx = (pose.still ? 0 : Math.sin(t * 1.3 + v * 3) * 2 * (1 - v)) + lean * 12 * (1 - v) + (s === "act" && !pose.still ? Math.sin(t * 6 + i) * 1.5 : 0);
    const k = amp ? .74 + .3 * voice(t, i) : 1;
    return { y: y - hop, x: FACE + dx, l: FACE + dx + (l - FACE) * k, r: FACE + dx + (r - FACE) * k, brk: brk && { c: brk.c + dx, w: brk.w } };
  });
  const ex = 12, gap = eye + sw;
  const out: Stroke[] = [];
  lines.forEach((line, i) => {
    const gaps: { c: number; w: number }[] = [];
    if (i === EYES || i === EYES + 1) gaps.push({ c: line.x - ex, w: gap }, { c: line.x + ex, w: gap });
    else if (i === MOUTH && mouth > .3) gaps.push({ c: line.x + gx * 2, w: mouth + sw });
    else if (line.brk) gaps.push(line.brk);
    out.push(...row(line.y, line.l, line.r, gaps));
  });
  // Leaves: two fall while it thinks (the bonsai loader), they fly off while it acts, one grows on top when it's done.
  for (let j = 0; j < 3; j++) {
    if (s === "think" && j < 2 && !pose.still) {
      const ph = ((t + j * 1.1) % 2.2) / 2.2, x0 = 30 + j * 38, dx = Math.sin(ph * TAU * 1.5) * 6;
      out.push({ y: 34 + ph * 54, a: x0 + dx - 4, b: x0 + dx + 4, o: ph < .85 ? 1 : (1 - ph) / .15 });
    } else if (s === "act" && !pose.still) {
      const ph = ((t + j * .37) % 1.1) / 1.1;
      out.push({ y: 26 + j * 12 - ph * 6, a: 70 + ph * 40, b: 78 + ph * 40, o: 1 - ph });
    } else if (s === "done" && j === 0) out.push({ y: 6 - hop, a: 50 - 8 * grow, b: 50 + 8 * grow, o: grow });
    else out.push(hidden());
  }
  // Ink: a pupil in each eye (closed lids for a blink and for "done"), and the mouth.
  const upper = lines[EYES], ye = (upper.y + lines[EYES + 1].y) / 2, pupil = Math.min(eye * .72, step * 1.05);
  for (const side of [-1, 1]) {
    const cx = upper.x + side * ex;
    if (lids || blink > .5) out.push({ y: ye + (lids ? 1 : 0), a: cx - eye * .42, b: cx + eye * .42, o: 1, w: sw * .9, ink: true });
    else { const px = cx + gx * (eye - pupil) * .5; out.push({ y: ye + gy * step * .35, a: px, b: px + .01, o: 1, w: pupil, ink: true }); }
  }
  if (mouth > .3) { const m = lines[MOUTH], half = Math.max(.01, mouth * .8 - sw * .9) / 2; out.push({ y: m.y, a: m.x + gx * 2 - half, b: m.x + gx * 2 + half, o: 1, w: sw * .9, ink: true }); }
  else out.push({ ...hidden(), ink: true });
  return out;
}
