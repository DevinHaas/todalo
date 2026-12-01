// Builds review-round-5.html: inlines a snapshot of Sprout (planning-visualization/coach-drop.html),
// patched so a `mood` (0..1) drives only the eyes and mouth, plus the Sanela fonts.
import fs from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const drop = fs.readFileSync(here + "../../planning-visualization/coach-drop.html", "utf8").split("\n");
let sprout = drop.slice(116, 263).join("\n"); // lines 117..263: helpers, sprout(), Tree, dropPath, Drop
const patch = (a, b) => { if (!sprout.includes(a)) throw new Error("patch target missing: " + a.slice(0, 60)); sprout = sprout.replace(a, b); };

// 1. mood steers gaze and the mouth gap (before the states, so speak/done still win)
patch("let blink = be.still ? 0 : blinkAt(t, be.seed);",
  `let blink = be.still ? 0 : blinkAt(t, be.seed);
  const MOOD = be.moodCur;
  if (MOOD != null) { const k = (MOOD - .5) * 2; gy = k < 0 ? -k * .9 : -k * .2; mouth = 11 + Math.abs(k) * 6 + (MOOD > .86 ? 3 : 0); if (MOOD < .2) blink = Math.max(blink, 0); }`);
// 2. mood mode: no leaves, no straight ink mouth (a curved one is drawn on top), happy eyes close
patch("  return out;\n}\n\n// ---- the tree",
  `  if (MOOD != null) {
    const R = rows[er], R2 = rows[er2], Mr = rows[mr];
    be.face = { lx:R.x - ex, rx:R.x + ex, ye:(R.y + R2.y) / 2, eye, mx:Mr.x + gx * 2, my:Mr.y, sw, step, gy };
    for (let j = 0; j < 3; j++) out[n * 3 + j] = hidden();
    out[out.length - 1] = { ...hidden(), ink:true, w:sw };
    if (MOOD > .86 && s !== "listen") { out[out.length - 2].o = 0; out[out.length - 3].o = 0; }
  }
  return out;
}

// ---- the tree`);
// 3. tween the mood and draw the curved mouth, brows and happy lids
patch("    const T = sprout(this, t), sw = this.opt.sw;",
  `    if (this.mood != null) this.moodCur = this.moodCur == null ? this.mood : this.moodCur + (this.mood - this.moodCur) * (1 - Math.exp(-dt * 8));
    const T = sprout(this, t), sw = this.opt.sw;`);
patch("      l.setAttribute(\"opacity\", clamp(c.o, 0, 1).toFixed(2)); l.setAttribute(\"stroke-width\", c.w.toFixed(2)); l.classList.toggle(\"ink\", c.ink); });",
  `      l.setAttribute("opacity", clamp(c.o, 0, 1).toFixed(2)); l.setAttribute("stroke-width", c.w.toFixed(2)); l.classList.toggle("ink", c.ink); });
    if (this.face) moodFace(this);`);

sprout += `
// ---- mood face: eyes and mouth only ----
function moodFace(tr) {
  if (!tr.fg) { tr.fg = document.createElementNS("http://www.w3.org/2000/svg", "g"); tr.fg.setAttribute("class", "mf"); tr.fg.innerHTML = '<path class="m"/><path class="b"/><path class="h"/>'; tr.svg.appendChild(tr.fg); }
  const f = tr.face, v = tr.moodCur, k = (v - .5) * 2, w = f.sw * 1.25, lean = tr.lean || 0;
  const [m, b, h] = tr.fg.children;
  // mouth: frown → flat → smile → open laugh
  const L = 10 + Math.abs(k) * 6, c = k * 6.5, x0 = f.mx - L / 2 + lean, x1 = f.mx + L / 2 + lean, y = f.my - c * .25;
  m.setAttribute("d", \`M\${x0} \${y}Q\${f.mx + lean} \${f.my + c * 1.1} \${x1} \${y}\` + (v > .86 ? "Z" : ""));
  m.setAttribute("fill", v > .86 ? "var(--eye, var(--fg))" : "none"); m.setAttribute("stroke-width", w);
  // worried brows below "A bit off"
  const a = clamp((.4 - v) / .4, 0, 1), by = f.ye - f.eye * .95, bw = f.eye * .45;
  b.setAttribute("d", a > .02 ? \`M\${f.lx - bw + lean} \${by + a * 1.2}L\${f.lx + bw + lean} \${by - a * 3}M\${f.rx + bw + lean} \${by + a * 1.2}L\${f.rx - bw + lean} \${by - a * 3}\` : "");
  b.setAttribute("stroke-width", w * .85); b.setAttribute("opacity", a);
  // closed happy eyes (^ ^) at the top
  const hx = f.eye * .45, hy = f.ye + 1.2;
  h.setAttribute("d", v > .86 ? \`M\${f.lx - hx + lean} \${hy}Q\${f.lx + lean} \${hy - 5} \${f.lx + hx + lean} \${hy}M\${f.rx - hx + lean} \${hy}Q\${f.rx + lean} \${hy - 5} \${f.rx + hx + lean} \${hy}\` : "");
  h.setAttribute("stroke-width", w);
}
`;

const font = n => fs.readFileSync(here + "../../../apps/client/src/assets/fonts/SANELA-" + n + ".woff2").toString("base64");
let html = fs.readFileSync(here + "review-round-5.src.html", "utf8");
html = html.replace("/*SPROUT*/", () => sprout).replace("/*SANELA_THIN*/", () => font("Thin"));
fs.writeFileSync(here + "review-round-5.html", html);
console.log("built", html.length);
