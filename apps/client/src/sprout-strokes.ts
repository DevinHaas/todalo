// The Coach's face: a young bonsai drawn in the logo's language (horizontal strokes
// with round caps, todalo-logo.svg). Every frame is a fixed list of strokes, so a
// change of mood is the same strokes sliding into a new shape. Eyes are gaps in the
// canopy with an ink pupil inside; the pupils carry the expression. Pure: the
// component (sprout.tsx) eases toward these targets and draws them.

export type SproutMood = "idle" | "listen" | "think" | "speak" | "act" | "done";

/** One stroke in a 100×100 box. `w` overrides the stroke width; `ink` draws it in the eye colour. */
export type Stroke = { y: number; a: number; b: number; o: number; w?: number; ink?: boolean };

export type SproutOptions = { rows: number; sw: number; optical: boolean };
/** Below 40px the head is bigger, the trunk shorter and the eyes larger, or the face is lost. */
export const sproutOptions = (px: number): SproutOptions => px < 40 ? { rows: 7, sw: 5.2, optical: true } : { rows: 11, sw: 3.4, optical: false };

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

/** The strokes at time `t` (seconds): rows × 3, then 3 leaves, then 3 ink strokes (pupils and mouth). */
export function sproutStrokes(pose: SproutPose, opt: SproutOptions, t: number): Stroke[] {
  const { rows: n, sw, optical } = opt, s = pose.mood, el = t - pose.since;
  let eye = optical ? 15 : 9, gx = pose.gaze.x, gy = pose.gaze.y, mouth = 0, amp = false, lean = 0, hop = 0, grow = 0, lids = false;
  let blink = pose.still ? 0 : blinkAt(t, pose.seed);
  if (s === "listen") { amp = true; eye += 3; blink = 0; gx *= .3; gy *= .3; }
  if (s === "think") { gx = .9; gy = -.9; blink = 0; }
  if (s === "speak") mouth = 4 + 9 * clamp(wob(t * 4, 2) + .3, 0, 1);
  if (s === "act") { lean = ease(el * 2); eye -= 3; gx = 1; gy = 0; }
  if (s === "done") { mouth = 14; lids = true; grow = ease(el * 1.5); hop = el < 1.2 ? Math.abs(Math.sin(el * 7)) * 4 * (1 - el / 1.2) : 0; }
  if (t - pose.poke < .4) { blink = 1; hop -= 3; }
  const top = optical ? 10 : 16, bot = optical ? 92 : 88, cut = optical ? .72 : .6, cv = optical ? .34 : .27, ch = optical ? .4 : .34, cw = optical ? 47 : 44;
  const step = (bot - top) / (n - 1);
  const lines: { y: number; x: number; hw: number; canopy?: boolean }[] = [], canopy: number[] = [];
  for (let i = 0; i < n; i++) {
    const y = top + step * i, v = i / (n - 1);
    if (i === n - 1) { lines.push({ y, x: 50, hw: optical ? 24 : 26 }); continue; }
    if (v < cut) {
      const k = (v - cv) / ch, hw = cw * Math.sqrt(Math.max(.06, 1 - k * k));
      const sway = pose.still ? 0 : Math.sin(t * 1.3 + v * 3) * 2 * (1 - v);
      lines.push({ y: y - hop, x: 52 + sway + lean * 12 * (1 - v) + (s === "act" && !pose.still ? Math.sin(t * 6 + i) * 1.5 : 0), hw: amp ? hw * (.74 + .3 * voice(t, i)) : hw, canopy: true });
      canopy.push(i); continue;
    }
    const tv = clamp((v - cut) / Math.max(.01, (n - 2) / (n - 1) - cut), 0, 1);
    lines.push({ y, x: 52 - tv * 14, hw: 5 + (1 - tv) * 4 });
  }
  const tall = optical || n >= 10;
  const ei = clamp(Math.round(canopy.length * (optical ? .42 : .5)) - (tall ? 1 : 0), 0, canopy.length - (tall ? 2 : 1));
  const er = canopy[ei], er2 = tall ? canopy[ei + 1] : er, mr = canopy[Math.min(canopy.length - 1, ei + (tall ? 2 : 1) + (n >= 10 && !optical ? 1 : 0))];
  const ex = optical ? 15 : 12, gap = eye + sw;
  const out: Stroke[] = [];
  lines.forEach((line, i) => {
    const gaps: { c: number; w: number }[] = [];
    if (i === er || i === er2) gaps.push({ c: line.x - ex, w: gap }, { c: line.x + ex, w: gap });
    else if (i === mr && mouth > .3) gaps.push({ c: line.x + gx * 2, w: mouth + sw });
    // The logo's small breaks, on a large tree only.
    else if (line.canopy && n >= 10 && !optical && i % 3 === 0) gaps.push({ c: line.x + ((i * 37) % 50) - 25, w: sw + 3 });
    out.push(...row(line.y, line.x - line.hw, line.x + line.hw, gaps));
  });
  // Leaves: two fall while it thinks (the bonsai loader), they fly off while it acts, one grows on top when it's done.
  for (let j = 0; j < 3; j++) {
    if (s === "think" && j < 2 && !pose.still) {
      const ph = ((t + j * 1.1) % 2.2) / 2.2, x0 = 30 + j * 38, dx = Math.sin(ph * TAU * 1.5) * 6;
      out.push({ y: 34 + ph * 54, a: x0 + dx - 4, b: x0 + dx + 4, o: ph < .85 ? 1 : (1 - ph) / .15 });
    } else if (s === "act" && !pose.still) {
      const ph = ((t + j * .37) % 1.1) / 1.1;
      out.push({ y: 26 + j * 12 - ph * 6, a: 70 + ph * 40, b: 78 + ph * 40, o: 1 - ph });
    } else if (s === "done" && j === 0) out.push({ y: (optical ? 2 : 6) - hop, a: 50 - 8 * grow, b: 50 + 8 * grow, o: grow });
    else out.push(hidden());
  }
  // Ink: a pupil in each eye (closed lids for a blink and for "done"), and the mouth.
  const upper = lines[er], lower = lines[er2], ye = (upper.y + lower.y) / 2;
  const pupil = Math.min(eye * (optical ? .85 : .72), tall ? step * (optical ? 1.25 : 1.05) : sw * 1.6);
  for (const side of [-1, 1]) {
    const cx = upper.x + side * ex;
    if (lids || blink > .5) out.push({ y: ye + (lids ? 1 : 0), a: cx - eye * .42, b: cx + eye * .42, o: 1, w: sw * .9, ink: true });
    else { const px = cx + gx * (eye - pupil) * .5; out.push({ y: ye + gy * (tall ? step * .35 : 0), a: px, b: px + .01, o: 1, w: pupil, ink: true }); }
  }
  if (mouth > .3) { const m = lines[mr], half = Math.max(.01, mouth * .8 - sw * .9) / 2; out.push({ y: m.y, a: m.x + gx * 2 - half, b: m.x + gx * 2 + half, o: 1, w: sw * .9, ink: true }); }
  else out.push({ ...hidden(), ink: true });
  return out;
}
