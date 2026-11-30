// Sprout, the Coach's character (planning-visualization round 11, option A):
// a young bonsai drawn in white horizontal strokes inside the brand-red
// liquid drop (the theme's brand colour, so it follows a custom accent), with ink pupils. Ported from .scratch/planning-visualization/coach-drop.html.
// The Evening review adds a mood (0 = Rough … 6 = Glowing) that only changes
// the eyes and the mouth: pupils look down and brows tilt when low, the mouth
// smiles when high, and at the top the eyes close into ^ ^ with an open mouth.
// ponytail: plain SVG redrawn every frame by one shared rAF loop; no canvas or WebGL.

export type SproutState = "idle" | "listen" | "think" | "speak" | "act" | "done";
interface Line { y: number; a: number; b: number; o: number; w?: number; ink?: boolean }
interface Options { rows: number; sw: number; ink: boolean; optical?: boolean }
interface Face { lx: number; rx: number; ye: number; eye: number; mx: number; my: number; sw: number }

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const wob = (t: number, s: number) => Math.sin(t * 1.7 + s) * .5 + Math.sin(t * 2.9 + s * 1.3) * .3 + Math.sin(t * 5.3 + s * 2.1) * .2;
const voice = (t: number, i: number) => clamp(.5 + .5 * wob(t * 2.4, i * 1.9), 0, 1) * (.55 + .45 * Math.abs(Math.sin(t * 3.3 + i * .4)));
const blinkAt = (t: number, seed: number) => { const period = 3.6 + seed, ph = (t + seed * 1.7) % period; return ph < .16 ? Math.sin(ph / .16 * Math.PI) : 0; };
const ease = (x: number) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
const hidden = (): Line => ({ y: 40, a: 52, b: 52, o: 0 });
const NS = "http://www.w3.org/2000/svg";
export const BIG: Options = { rows: 11, sw: 3.4, ink: true };
export const SMALL: Options = { rows: 7, sw: 5.2, optical: true, ink: true };

function row(y: number, x0: number, x1: number, gaps: { c: number; w: number }[] = []): Line[] {
  const g = gaps.filter(q => q.w > 0 && q.c - q.w / 2 > x0 + 1 && q.c + q.w / 2 < x1 - 1).sort((a, b) => a.c - b.c).slice(0, 2);
  const p = [x0]; g.forEach(q => p.push(q.c - q.w / 2, q.c + q.w / 2)); p.push(x1);
  const out: Line[] = []; for (let i = 0; i < p.length; i += 2) out.push({ y, a: p[i]!, b: p[i + 1]!, o: 1 });
  while (out.length < 3) out.push({ ...out[out.length - 1]! });
  return out;
}

/** One tree on screen: its options, state, gaze and the mood being shown. */
class Tree {
  state: SproutState = "idle"; since = 0; poke = -9; gaze = { x: 0, y: 0 }; lean = 0;
  mood: number | null = null; moodCur: number | null = null; face: Face | null = null;
  readonly seed = Math.random() * 2;
  readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  readonly svg: SVGSVGElement;
  private cur: Line[] | null = null;
  private lines: SVGLineElement[] = [];
  private faceGroup: SVGGElement | null = null;
  constructor(host: HTMLElement, px: number, readonly opt: Options) {
    this.svg = document.createElementNS(NS, "svg");
    this.svg.setAttribute("class", "sprout-being"); this.svg.setAttribute("viewBox", "0 0 100 100");
    this.svg.setAttribute("width", String(px)); this.svg.setAttribute("height", String(px)); this.svg.setAttribute("aria-hidden", "true");
    host.appendChild(this.svg);
  }
  set(state: SproutState) { if (state !== this.state) { this.state = state; this.since = performance.now() / 1000; } }

  private shape(t: number): Line[] {
    const { rows: n, sw, ink, optical } = this.opt, s = this.state, el = t - this.since;
    let eye = optical ? 15 : 9, gx = this.gaze.x, gy = this.gaze.y, mouth = 0, amp = false, lean = 0, hop = 0, grow = 0, lids = false;
    let blink = this.still ? 0 : blinkAt(t, this.seed);
    const mood = this.moodCur;
    if (mood !== null) { const k = (mood - .5) * 2; gy = k < 0 ? -k * .9 : -k * .2; mouth = 11 + Math.abs(k) * 6 + (mood > .86 ? 3 : 0); }
    if (s === "listen") { amp = true; eye += 3; blink = 0; gx *= .3; gy *= .3; }
    if (s === "think") { gx = .9; gy = -.9; blink = 0; }
    if (s === "speak") mouth = 4 + 9 * clamp(wob(t * 4, 2) + .3, 0, 1);
    if (s === "act") { lean = ease(el * 2); eye -= 3; gx = 1; gy = 0; }
    if (s === "done") { mouth = 14; lids = true; grow = ease(el * 1.5); hop = el < 1.2 ? Math.abs(Math.sin(el * 7)) * 4 * (1 - el / 1.2) : 0; }
    if (t - this.poke < .4) { blink = 1; hop -= 3; }
    const top = optical ? 10 : 16, bot = optical ? 92 : 88, cut = optical ? .72 : .6, cv = optical ? .34 : .27, ch = optical ? .4 : .34, cw = optical ? 47 : 44;
    const step = (bot - top) / (n - 1), rows: { y: number; x: number; hw: number; canopy?: boolean }[] = [], canopy: number[] = [];
    for (let i = 0; i < n; i++) {
      const y = top + step * i, v = i / (n - 1);
      if (i === n - 1) { rows.push({ y, x: 50, hw: optical ? 24 : 26 }); continue; }
      if (v < cut) {
        const k = (v - cv) / ch, hw0 = cw * Math.sqrt(Math.max(.06, 1 - k * k));
        const sway = this.still ? 0 : Math.sin(t * 1.3 + v * 3) * 2 * (1 - v);
        rows.push({ y: y - hop, x: 52 + sway + lean * 12 * (1 - v) + (s === "act" ? Math.sin(t * 6 + i) * 1.5 : 0), hw: amp ? hw0 * (.74 + .3 * voice(t, i)) : hw0, canopy: true });
        canopy.push(i); continue;
      }
      const tv = clamp((v - cut) / Math.max(.01, (n - 2) / (n - 1) - cut), 0, 1);
      rows.push({ y, x: 52 - tv * 14, hw: 5 + (1 - tv) * 4 });
    }
    const tall = optical || n >= 10;
    let ei = Math.round(canopy.length * (optical ? .42 : .5)) - (tall ? 1 : 0);
    if (!ink && gy < -.45) ei -= 1;
    ei = clamp(ei, 0, canopy.length - (tall ? 2 : 1));
    const er = canopy[ei]!, er2 = tall ? canopy[ei + 1]! : er, mr = canopy[Math.min(canopy.length - 1, ei + (tall ? 2 : 1) + (n >= 10 && !optical ? 1 : 0))]!;
    const ex = optical ? 15 : 12, shiftX = ink ? 0 : gx * 6;
    const vis = ink ? eye : eye * (1 - blink), gw = vis > .3 ? vis + sw : 0;
    const out: Line[] = [];
    rows.forEach((r, i) => {
      const gaps: { c: number; w: number }[] = [];
      if (i === er || i === er2) gaps.push({ c: r.x - ex + shiftX, w: gw }, { c: r.x + ex + shiftX, w: gw });
      else if (i === mr && mouth > .3) gaps.push({ c: r.x + gx * 2, w: mouth + sw });
      else if (r.canopy && n >= 10 && !optical && i % 3 === 0) gaps.push({ c: r.x + ((i * 37) % 50) - 25, w: sw + 3 });
      out.push(...row(r.y, r.x - r.hw, r.x + r.hw, gaps));
    });
    for (let j = 0; j < 3; j++) {
      if (mood !== null) out.push(hidden());
      else if (s === "think" && j < 2) { const period = 2.2, ph = ((t + j * 1.1) % period) / period, x0 = 30 + j * 38, dx = Math.sin(ph * TAU * 1.5) * 6; out.push({ y: 34 + ph * 54, a: x0 + dx - 4, b: x0 + dx + 4, o: ph < .85 ? 1 : (1 - ph) / .15 }); }
      else if (s === "act") { const period = 1.1, ph = ((t + j * .37) % period) / period; out.push({ y: 26 + j * 12 - ph * 6, a: 70 + ph * 40, b: 78 + ph * 40, o: 1 - ph }); }
      else if (s === "done" && j === 0) out.push({ y: (optical ? 2 : 6) - hop, a: 50 - 8 * grow, b: 50 + 8 * grow, o: grow });
      else out.push(hidden());
    }
    const R = rows[er]!, R2 = rows[er2]!, ye = (R.y + R2.y) / 2;
    if (ink) {
      const pd = Math.min(eye * (optical ? .85 : .72), tall ? step * (optical ? 1.25 : 1.05) : sw * 1.6);
      const closed = lids || blink > .5;
      for (const side of [-1, 1]) {
        const cx = R.x + side * ex;
        if (closed) out.push({ y: ye + (lids ? 1 : 0), a: cx - eye * .42, b: cx + eye * .42, o: 1, w: sw * .9, ink: true });
        else { const px = cx + gx * (eye - pd) * .5, py = ye + gy * (tall ? step * .35 : 0); out.push({ y: py, a: px, b: px + .01, o: 1, w: pd, ink: true }); }
      }
      if (mouth > .3 && mood === null) { const M = rows[mr]!, L = Math.max(.01, mouth * .8 - sw * .9); out.push({ y: M.y, a: M.x + gx * 2 - L / 2, b: M.x + gx * 2 + L / 2, o: 1, w: sw * .9, ink: true }); }
      else out.push({ ...hidden(), ink: true, w: sw });
    } else out.push(hidden(), hidden(), hidden());
    if (mood !== null) {
      const M = rows[mr]!;
      this.face = { lx: R.x - ex, rx: R.x + ex, ye, eye, mx: M.x + gx * 2, my: M.y, sw };
      // Happy eyes are drawn as ^ ^ on top, so the pupils step aside.
      if (mood > .86 && s !== "listen") { out[out.length - 2]!.o = 0; out[out.length - 3]!.o = 0; }
    } else this.face = null;
    return out;
  }

  frame(t: number, dt: number) {
    if (this.mood !== null) this.moodCur = this.moodCur === null ? this.mood : this.moodCur + (this.mood - this.moodCur) * (1 - Math.exp(-dt * 8));
    const target = this.shape(t), sw = this.opt.sw;
    if (!this.cur || this.cur.length !== target.length) this.cur = target.map(line => ({ ...line, w: line.w ?? sw }));
    const f = 1 - Math.exp(-dt * 12);
    target.forEach((g, i) => {
      const c = this.cur![i]!;
      c.y += (g.y - c.y) * f; c.a += (g.a - c.a) * f; c.b += (g.b - c.b) * f; c.o += (g.o - c.o) * f;
      c.w = c.w! + ((g.w ?? sw) - c.w!) * f; c.ink = Boolean(g.ink);
    });
    while (this.lines.length < this.cur.length) { const line = document.createElementNS(NS, "line"); this.svg.appendChild(line); this.lines.push(line); }
    this.cur.forEach((c, i) => {
      const line = this.lines[i]!;
      line.setAttribute("x1", (c.a + this.lean).toFixed(2)); line.setAttribute("x2", (Math.max(c.a, c.b) + this.lean).toFixed(2));
      line.setAttribute("y1", c.y.toFixed(2)); line.setAttribute("y2", c.y.toFixed(2));
      line.setAttribute("opacity", clamp(c.o, 0, 1).toFixed(2)); line.setAttribute("stroke-width", c.w!.toFixed(2));
      line.classList.toggle("ink", Boolean(c.ink));
    });
    this.drawFace();
  }

  /** The mood's mouth (frown → flat → smile → open laugh), worried brows and happy ^ ^ eyes. */
  private drawFace() {
    if (!this.face || this.moodCur === null) { this.faceGroup?.setAttribute("opacity", "0"); return; }
    if (!this.faceGroup) {
      this.faceGroup = document.createElementNS(NS, "g"); this.faceGroup.setAttribute("class", "sprout-face");
      for (let i = 0; i < 3; i++) this.faceGroup.appendChild(document.createElementNS(NS, "path"));
      this.svg.appendChild(this.faceGroup);
    }
    this.faceGroup.setAttribute("opacity", "1");
    const f = this.face, v = this.moodCur, k = (v - .5) * 2, w = f.sw * 1.25, l = this.lean;
    const [m, b, h] = [...this.faceGroup.children] as SVGPathElement[];
    const L = 10 + Math.abs(k) * 6, c = k * 6.5, y = f.my - c * .25;
    m!.setAttribute("d", `M${f.mx - L / 2 + l} ${y}Q${f.mx + l} ${f.my + c * 1.1} ${f.mx + L / 2 + l} ${y}${v > .86 ? "Z" : ""}`);
    m!.setAttribute("fill", v > .86 ? "currentColor" : "none"); m!.setAttribute("stroke-width", String(w));
    const a = clamp((.4 - v) / .4, 0, 1), by = f.ye - f.eye * .95, bw = f.eye * .45;
    b!.setAttribute("d", a > .02 ? `M${f.lx - bw + l} ${by + a * 1.2}L${f.lx + bw + l} ${by - a * 3}M${f.rx + bw + l} ${by + a * 1.2}L${f.rx - bw + l} ${by - a * 3}` : "");
    b!.setAttribute("stroke-width", String(w * .85)); b!.setAttribute("opacity", String(a));
    const hx = f.eye * .45, hy = f.ye + 1.2;
    h!.setAttribute("d", v > .86 && this.state !== "listen" ? `M${f.lx - hx + l} ${hy}Q${f.lx + l} ${hy - 5} ${f.lx + hx + l} ${hy}M${f.rx - hx + l} ${hy}Q${f.rx + l} ${hy - 5} ${f.rx + hx + l} ${hy}` : "");
    h!.setAttribute("stroke-width", String(w));
  }
}

/** The honey drop's wobbling outline, overdamped like liquid.ts. */
function dropPath(R: number, t: number, state: SproutState, since: number, poke: number, seed: number) {
  const el = t - since, N = 56; let sx = 1, sy = 1, lean = 0, a3 = .022, a5 = .012, ph = t * .9;
  if (state === "listen") { a3 = .02 + .035 * voice(t, 1); a5 = .02 + .03 * voice(t, 3); ph = t * 2; }
  if (state === "think") { a3 = .04; ph = t * .5; }
  if (state === "speak") { const p = .025 * clamp(wob(t * 4, 2) + .3, 0, 1); sx += p; sy += p; }
  if (state === "act") { const k = ease(el * 1.5); sx = 1 + .12 * k; sy = 1 - .08 * k; lean = -.18 * k; }
  if (state === "done" && el < 1.6) { const bounce = Math.sin(el * 9) * Math.exp(-el * 2.6); sx = 1 + .1 * bounce; sy = 1 - .12 * bounce; }
  if (t - poke < .5) { const bounce = Math.sin((t - poke) * 12) * Math.exp(-(t - poke) * 5); sx += .1 * bounce; sy -= .12 * bounce; }
  let d = "";
  for (let i = 0; i <= N; i++) {
    const th = i / N * TAU, r = R * (1 + a3 * Math.sin(3 * th + ph + seed) + a5 * Math.sin(5 * th - ph * 1.3 + seed * 2));
    const x = Math.cos(th) * r * sx + lean * R * (Math.sin(th) + 1) * .5, y = Math.sin(th) * r * sy + R * (1 - sy);
    d += (i ? "L" : "M") + x.toFixed(2) + " " + y.toFixed(2);
  }
  return { d: d + "Z", lean: lean * R, sy };
}

/** Sprout in the red drop, mounted into `host`. Call `destroy` on unmount. */
export class SproutDrop {
  readonly tree: Tree;
  private state: SproutState = "idle"; private since = 0; private poked = -9; private lx = 0;
  private readonly seed = Math.random() * 3;
  private readonly body: SVGPathElement;
  private readonly carrier: HTMLDivElement;
  private readonly root: HTMLDivElement;
  constructor(host: HTMLElement, private readonly R: number, treePx: number, opt: Options = BIG) {
    const W = R * 2 + 24;
    this.root = document.createElement("div");
    this.root.className = "sprout-drop"; this.root.style.width = `${W}px`; this.root.style.height = `${W}px`;
    const id = `sprout-${Math.random().toString(36).slice(2, 8)}`;
    this.root.innerHTML = `<svg width="${W}" height="${W}" aria-hidden="true"><defs>
        <radialGradient id="${id}-red" cx="38%" cy="32%" r="75%"><stop offset="0" style="stop-color:color-mix(in oklch, var(--color-brand) 78%, #fff)"/><stop offset=".55" style="stop-color:var(--color-brand)"/><stop offset="1" style="stop-color:color-mix(in oklch, var(--color-brand) 82%, #000)"/></radialGradient>
        <filter id="${id}-soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter></defs>
      <g transform="translate(${W / 2} ${W / 2})"><ellipse cx="0" cy="${R * .92}" rx="${R * .8}" ry="${R * .16}" fill="#000" opacity=".22" filter="url(#${id}-soft)"/>
      <path class="sprout-body" fill="url(#${id}-red)"/></g></svg>`;
    this.body = this.root.querySelector("path")!;
    this.carrier = document.createElement("div");
    this.carrier.className = "sprout-carrier"; this.carrier.style.left = `${W / 2 - treePx / 2}px`; this.carrier.style.top = `${W / 2 - treePx * .5}px`;
    this.root.appendChild(this.carrier);
    this.root.insertAdjacentHTML("beforeend", `<svg width="${W}" height="${W}" aria-hidden="true" style="pointer-events:none"><g transform="translate(${W / 2} ${W / 2})">
      <ellipse cx="${-R * .52}" cy="${-R * .56}" rx="${R * .18}" ry="${R * .08}" transform="rotate(-40 ${-R * .52} ${-R * .56})" fill="#fff" opacity=".32"/></g></svg>`);
    host.appendChild(this.root);
    this.tree = new Tree(this.carrier, treePx, opt);
    this.root.addEventListener("click", () => this.poke());
    loop.add(this);
  }
  poke() { this.poked = this.tree.poke = performance.now() / 1000; }
  set(state: SproutState) { if (state !== this.state) { this.state = state; this.since = performance.now() / 1000; } this.tree.set(state); }
  /** 0 = Rough … 1 = Glowing; null shows the plain Coach face. */
  setMood(mood: number | null) { this.tree.mood = mood; if (mood === null) this.tree.moodCur = null; }
  frame(t: number, dt: number) {
    const p = dropPath(this.R, t, this.state, this.since, this.poked, this.seed);
    this.body.setAttribute("d", p.d);
    // The tree rides the liquid: it follows the lean with a lag and the squash.
    this.lx += (p.lean * .6 + Math.sin(t * .9 + this.seed) * this.R * .02 - this.lx) * .08;
    this.carrier.style.transform = `translate(${this.lx.toFixed(2)}px, ${((1 - p.sy) * this.R * .6).toFixed(2)}px)`;
    this.tree.frame(t, dt);
  }
  destroy() { loop.delete(this); this.root.remove(); }
}

/** One animation loop for every Sprout on screen; it stops when none is mounted. */
const loop = (() => {
  const drops = new Set<SproutDrop>();
  let last = 0, frame = 0;
  const tick = () => {
    const t = performance.now() / 1000, dt = Math.min(.05, t - last); last = t;
    drops.forEach(drop => drop.frame(t, dt));
    frame = drops.size ? requestAnimationFrame(tick) : 0;
  };
  return {
    add(drop: SproutDrop) { drops.add(drop); if (!frame) { last = performance.now() / 1000; frame = requestAnimationFrame(tick); } },
    delete(drop: SproutDrop) { drops.delete(drop); if (!drops.size && frame) { cancelAnimationFrame(frame); frame = 0; } },
  };
})();
