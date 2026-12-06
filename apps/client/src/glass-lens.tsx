// The tab bar's lens as a clear, liquid glass pill, drawn pixel by pixel in WebGL and matched to iOS 26's
// tab bar frame by frame. Per-pixel sampling on a distance field, after OverShifted/LiquidGlass (MIT): the
// glass bends what is behind it.
//
// - What it sees: the bar and the page around it (a capsule of the bar's colour with its lit edge, on the
//   page's colour: the web view can't read its own pixels back, so these are modelled), and over them the
//   lens's own copy of the tabs in the accent, each grown a little about its middle, as iOS grows them.
// - Refraction: on the pill's distance field, each pixel samples along its line from the pill's spine,
//   scaled by lensScale. The bend is nothing at the very rim, swells just inside it and fades toward the
//   middle, so what crosses the rim stays joined to itself outside: the bar's edge runs into the lens,
//   swings smoothly inward (the lens reaches past the bar, so the page shows as a dark band beyond it)
//   and swings back out at the other side, one fluid line, pressed in where the glass is.
// - Near the rim the tabs are stretched outward and smeared along the bend, so a glyph near the edge runs out to it, like liquid.
// - Chromatic dispersion: red, green and blue scale slightly differently, so colour parts where things bend.
// - Rim: a hairline of shade outside a hairline of light, brightest along the top and bottom.
// - Material deformation: the pill stretches along its motion and squashes across it, springing back with
//   a wobble when it stops.
//
// Each frame the shader reads where the tab copy and the bar sit relative to the lens, so it follows the
// CSS glide, overshoot and drag exactly. Without WebGL the plain CSS lens shows, unbent.
import { useEffect, useRef } from "react";

/** The bend: how far outward a pixel looks, over the radius, is gain·depth·e^(−depth/reach). */
const optics = { gain: 2.46, reach: 0.114 };

/**
 * How much further from the pill's spine a pixel looks, at `depth` = its distance in from the rim over
 * the pill's radius (0 at the rim, 1 on the spine). 1 at the rim, so shapes crossing it stay joined;
 * most bent about a tenth of the way in; 1.11× a sixth of the way in (measured on iOS: the bar's edge,
 * 6pt inside the rim of a 35pt lens, shows 3.3pt further in); easing back to 1 toward the middle.
 * The shader does the same per pixel.
 */
export function lensScale(depth: number) {
  return 1 + optics.gain * depth * Math.exp(-depth / optics.reach) / Math.max(0.25, 1 - depth);
}

/**
 * A damped spring (value, velocity) stepped toward `goal` for `ms`, 8 ms at a time. Under-damped, so it
 * overshoots and wobbles once or twice as it settles.
 */
export function stepSpring(state: { value: number; velocity: number }, goal: number, ms: number, stiffness: number, damping: number) {
  for (let left = ms; left > 0; left -= 8) {
    const dt = Math.min(8, left);
    state.velocity += ((goal - state.value) * stiffness - state.velocity * damping) * dt;
    state.value += state.velocity * dt;
  }
  return state;
}

/** The pill's squash and stretch for a speed along the bar (px/ms): up to 8% longer, and thinner. */
export const stretchFor = (speed: number) => Math.min(0.08, Math.abs(speed) * 0.06);

/** How far in from the rim (over the radius) the tabs show stretched and smeared: about 8pt on iOS's 35pt lens. */
const STRETCH = 0.24;
/** How much harder the glass bends the tabs than the bar behind them: glyphs smear as on iOS, the bar's edge stays one line. */
const TABS = 2;
/** How much the tabs grow in the lens (iOS: a 20pt icon shows at 23.5pt). */
const ZOOM = 1.17;

const vertex = `attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }`;
// Coordinates in CSS px, y down, from the canvas's corner; the texture is the tab copy with a margin.
// The canvas reaches `margin` past the lifted lens, so the pill can stretch; at rest the pill is the lifted
// lens inset by `rest` (the capsule in the bar), and `lift` grows it from one to the other.
const fragment = `precision highp float;
uniform sampler2D tex;
uniform vec2 size, texSize, offset, margin, rest, barMin, barMax, cell;
uniform vec3 page, bar, edge, tint;
uniform float dpr, strength, lift, stretch, dark, zoom;
const float GAIN = ${optics.gain.toFixed(3)}, REACH = ${optics.reach.toFixed(3)};
const float STRETCH = ${STRETCH.toFixed(3)}, TABS = ${TABS.toFixed(3)};
// The tab copy at p, each tab grown by zoom about the middle of its cell.
vec4 grown(vec2 p, vec2 origin) {
  vec2 local = p - origin;
  vec2 middle = vec2((floor(local.x / cell.x) + 0.5) * cell.x, cell.y * 0.5);
  vec2 from = origin + middle + (local - middle) / zoom;
  vec2 uv = (from + offset) / texSize;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return texture2D(tex, uv);
}
vec4 soft(vec2 p, vec2 origin, float r) {
  return (grown(p, origin) * 2.0 + grown(p + vec2(r, 0.0), origin) + grown(p - vec2(r, 0.0), origin) + grown(p + vec2(0.0, r), origin) + grown(p - vec2(0.0, r), origin)) / 6.0;
}
// The bar on the page: its colour inside its capsule, a lit hairline along its edge.
vec3 behind(vec2 q) {
  vec2 half_ = (barMax - barMin) * 0.5, mid = (barMin + barMax) * 0.5;
  vec2 s = vec2(clamp(q.x, mid.x - half_.x + half_.y, mid.x + half_.x - half_.y), mid.y);
  float d = length(q - s) - half_.y;
  vec3 color = mix(bar, page, smoothstep(-0.5, 0.5, d));
  return color + edge * (smoothstep(-1.7, -0.8, d) * smoothstep(0.4, -0.2, d) + 0.2 * smoothstep(-7.0, 0.0, d) * step(d, 0.0));
}
float scaleAt(float depth) {
  return 1.0 + GAIN * depth * exp(-depth / REACH) / max(0.25, 1.0 - depth);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * dpr - gl_FragCoord.y) / dpr;
  vec2 c = size * 0.5;
  // The shape: grown from the capsule by the lift, longer along the motion and thinner across it.
  vec2 extent = (c - margin - rest * (1.0 - lift)) * vec2(1.0 + stretch, 1.0 - stretch * 0.8);
  float r = extent.y;
  vec2 spine = vec2(clamp(p.x, c.x - extent.x + r, c.x + extent.x - r), c.y);
  vec2 v = p - spine;
  float inside = r - length(v);
  float cover = clamp(inside * dpr + 0.5, 0.0, 1.0);
  if (cover <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float depth = clamp(inside / r, 0.0, 1.0);
  vec2 origin = -offset + (texSize - vec2(cell.x * 4.0, cell.y)) * 0.5;

  // Refraction along the line from the spine, by channel: the bar and page straight through the curve,
  // the tabs stretched outward in the rim's last stretch.
  float bent = (scaleAt(depth) - 1.0) * strength;
  float zone = STRETCH * strength;
  float deep = depth < zone ? zone - (zone - depth) * 0.3 : depth;
  float bentTabs = (1.0 - deep) / max(1.0 - depth, 0.001) * (1.0 + (scaleAt(deep) - 1.0) * strength * TABS) - 1.0;
  float blur = (0.25 + 4.0 * bent) * strength;
  vec3 spread = vec3(0.9, 1.0, 1.1);
  vec3 split = vec3(0.84, 1.0, 1.16);
  // Towards the rim the glass smears what it shows along the bend: nine looks, each bent a little more or less.
  float smear = 0.7 * smoothstep(zone * 1.6, 0.0, depth) * strength;
  vec4 red = vec4(0.0), green = vec4(0.0), blue = vec4(0.0);
  for (int i = 0; i < 9; i++) {
    float k = 1.0 + smear * (float(i) - 4.0) / 4.0;
    red += soft(spine + v * (1.0 + bentTabs * split.r * k), origin, blur);
    green += soft(spine + v * (1.0 + bentTabs * split.g * k), origin, blur);
    blue += soft(spine + v * (1.0 + bentTabs * split.b * k), origin, blur);
  }
  red /= 9.0; green /= 9.0; blue /= 9.0;
  vec4 seen = vec4(red.r, green.g, blue.b, max(red.a, max(green.a, blue.a)));
  vec3 back = vec3(behind(spine + v * (1.0 + bent * spread.r)).r, behind(spine + v * (1.0 + bent * spread.g)).g, behind(spine + v * (1.0 + bent * spread.b)).b);
  // At rest the capsule's tint over the bar; lifted, clear.
  back = mix(mix(back, tint, mix(0.08, 0.42, dark)), back + 0.008, clamp(lift, 0.0, 1.0));
  vec3 color = back * (1.0 - seen.a) + seen.rgb;

  // Rim: a hairline of shade, then one of light, strongest along the top, then the bottom.
  float px = inside * dpr;
  vec2 n = v / max(length(v), 0.001);
  float lit = (n.y < 0.0 ? 0.45 : 0.26) * n.y * n.y + 0.03;
  color += lit * smoothstep(0.6, 1.4, px) * smoothstep(3.0, 1.8, px) * strength;
  color *= 1.0 - 0.45 * smoothstep(1.3, 0.5, px) * strength * mix(0.4, 1.0, dark);
  gl_FragColor = vec4(color * cover, cover);
}`;

/** The tab copy drawn into a canvas at `dpr`, with `pad` px of empty margin around it. */
async function drawTabs(tabs: HTMLElement, pad: number, dpr: number) {
  const width = tabs.offsetWidth + pad * 2, height = tabs.offsetHeight + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * dpr); canvas.height = Math.ceil(height * dpr);
  const context = canvas.getContext("2d");
  if (!context) return null;
  const origin = tabs.getBoundingClientRect(), unscale = tabs.offsetWidth / origin.width;
  const box = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return { x: (rect.left - origin.left) * unscale + pad, y: (rect.top - origin.top) * unscale + pad, w: rect.width * unscale, h: rect.height * unscale };
  };
  await Promise.all(Array.from(tabs.querySelectorAll("svg"), async (svg) => {
    const at = box(svg), copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    // Rasterised at the screen's density; currentColor resolves against the colour set on the copy.
    copy.setAttribute("width", String(at.w * dpr)); copy.setAttribute("height", String(at.h * dpr));
    copy.style.color = getComputedStyle(svg).color;
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    await image.decode();
    context.drawImage(image, at.x * dpr, at.y * dpr, at.w * dpr, at.h * dpr);
  }));
  context.scale(dpr, dpr);
  context.textAlign = "center"; context.textBaseline = "middle";
  for (const label of tabs.querySelectorAll(".tab > span")) {
    const style = getComputedStyle(label), at = box(label);
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    if ("letterSpacing" in context) context.letterSpacing = style.letterSpacing;
    context.fillStyle = style.color;
    context.fillText(label.textContent ?? "", at.x + at.w / 2, at.y + at.h / 2);
  }
  return { canvas, width, height };
}

/** A CSS colour (any syntax, var() resolved inside `host`) as 0–1 RGB, over `under` if it is translucent. */
function rgb(host: HTMLElement, css: string, under: readonly number[] = [0, 0, 0]): [number, number, number] {
  const probe = document.createElement("span");
  probe.style.cssText = `position:absolute;width:0;height:0;background:${css}`;
  host.append(probe);
  const value = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!pixel) return [under[0] ?? 0, under[1] ?? 0, under[2] ?? 0];
  pixel.fillStyle = `rgb(${under.map(channel => Math.round(channel * 255)).join(" ")})`; pixel.fillRect(0, 0, 1, 1);
  pixel.fillStyle = value; pixel.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = pixel.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

function link(gl: WebGLRenderingContext) {
  const shader = (type: number, source: string) => {
    const made = gl.createShader(type)!;
    gl.shaderSource(made, source); gl.compileShader(made);
    return made;
  };
  const linked = gl.createProgram()!;
  gl.attachShader(linked, shader(gl.VERTEX_SHADER, vertex));
  gl.attachShader(linked, shader(gl.FRAGMENT_SHADER, fragment));
  gl.bindAttribLocation(linked, 0, "a");
  gl.linkProgram(linked);
  return gl.getProgramParameter(linked, gl.LINK_STATUS) ? linked : null;
}

/**
 * The lens's glass: a canvas over the lens (a sibling of .tab-lens in .tab-indicator), forming while
 * `lifted` and easing back to the resting capsule after. While it draws, the indicator carries data-glass
 * and styles.css hides the CSS lens under it.
 */
export function LensGlass({ lifted }: { lifted: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef(() => {});
  const target = useRef(0);
  target.current = lifted ? 1 : 0;

  useEffect(() => {
    const element = canvas.current, indicator = element?.parentElement;
    const bar = indicator?.parentElement, lens = indicator?.querySelector<HTMLElement>(".tab-lens"), tabs = lens?.querySelector<HTMLElement>(".tab-lens-tabs");
    const gl = element?.getContext("webgl", { premultipliedAlpha: true, alpha: true });
    const linked = gl && link(gl);
    if (!element || !indicator || !bar || !lens || !tabs || !gl || !linked) return;
    gl.useProgram(linked);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, value);
    const names = ["size", "texSize", "offset", "margin", "rest", "barMin", "barMax", "cell", "page", "bar", "edge", "tint", "dpr", "strength", "lift", "stretch", "dark", "zoom"] as const;
    const at = Object.fromEntries(names.map(name => [name, gl.getUniformLocation(linked, name)])) as Record<typeof names[number], WebGLUniformLocation | null>;

    let texture: { width: number; height: number; pad: number } | null = null;
    type Rgb = [number, number, number];
    const mix = (from: Rgb, to: Rgb, by: number) => from.map((channel, at) => channel + (to[at]! - channel) * by) as Rgb;
    let page: Rgb = [0.5, 0.5, 0.5], ink = page, barRest = page, press = 0, dark = false;
    let drawing = 0, strength = 0, last = 0, frame = 0, alive = true, previousX = Number.NaN, speed = 0;
    const grow = { value: 0, velocity: 0 }, stretch = { value: 0, velocity: 0 };
    // Drawn afresh at each lift (size, theme or today's date may have changed); until the new copy is
    // ready the previous one serves.
    const paint = async () => {
      const ticket = ++drawing, dpr = window.devicePixelRatio || 1;
      dark = document.documentElement.classList.contains("dark");
      // What the glass sees behind it: the page, the bar over it (lighter while pressed, styles.css
      // --tab-press), and the ink the bar's edge and the resting capsule are tinted with.
      page = rgb(lens, "var(--background)"); ink = rgb(lens, "var(--foreground)");
      const style = getComputedStyle(bar);
      barRest = rgb(lens, style.backgroundColor, page);
      press = parseFloat(style.getPropertyValue("--tab-press")) || 0;
      // Room for the rim to look outward past the copy's edge.
      const pad = 8;
      const drawn = await drawTabs(tabs, pad, dpr).catch(() => null);
      if (!alive || !drawn || ticket !== drawing) return;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawn.canvas);
      texture = { width: drawn.width, height: drawn.height, pad };
    };
    const settle = () => {
      delete indicator.dataset.glass;
      indicator.style.removeProperty("filter");
      last = frame = 0; previousX = Number.NaN; speed = 0;
      grow.value = grow.velocity = stretch.value = stretch.velocity = 0;
    };
    const tick = (now: number) => {
      const step = last ? Math.min(64, now - last) : 16;
      last = now;
      // The glass forms as the lens lifts and flattens as it settles; the shape grows and shrinks on a spring.
      strength = target.current + (strength - target.current) * Math.exp(-step / 70);
      stepSpring(grow, target.current, step, 0.0012, 0.042);
      const resting = target.current === 0 && strength < 0.01 && Math.abs(grow.value) < 0.005 && Math.abs(grow.velocity) < 0.0002 && Math.abs(stretch.value) < 0.002;
      if (resting) { settle(); return; }
      frame = requestAnimationFrame(tick);
      if (!texture) return;
      const dpr = window.devicePixelRatio || 1, width = element.offsetWidth, height = element.offsetHeight;
      if (element.width !== Math.round(width * dpr) || element.height !== Math.round(height * dpr)) {
        element.width = Math.round(width * dpr); element.height = Math.round(height * dpr);
      }
      gl.viewport(0, 0, element.width, element.height);
      const box = element.getBoundingClientRect(), tabsRect = tabs.getBoundingClientRect(), barRect = bar.getBoundingClientRect();
      const unscale = width / box.width;
      // Motion: speed along the bar in px/ms drives the squash and stretch and the shadow.
      const x = box.left * unscale;
      const velocity = Number.isNaN(previousX) ? 0 : (x - previousX) / step;
      previousX = x;
      speed += (Math.min(1, Math.abs(velocity) / 1.2) - speed) * 0.25;
      stepSpring(stretch, stretchFor(velocity) * target.current, step, 0.0009, 0.025);
      gl.uniform2f(at.size, width, height);
      gl.uniform2f(at.texSize, texture.width, texture.height);
      gl.uniform2f(at.offset, (box.left - tabsRect.left) * unscale + texture.pad, (box.top - tabsRect.top) * unscale + texture.pad);
      gl.uniform2f(at.margin, lens.offsetLeft - element.offsetLeft, lens.offsetTop - element.offsetTop);
      gl.uniform2f(at.rest, -lens.offsetLeft, -lens.offsetTop);
      gl.uniform2f(at.barMin, (barRect.left - box.left) * unscale, (barRect.top - box.top) * unscale);
      gl.uniform2f(at.barMax, (barRect.right - box.left) * unscale, (barRect.bottom - box.top) * unscale);
      gl.uniform2f(at.cell, tabs.offsetWidth / 4, tabs.offsetHeight);
      gl.uniform3f(at.page, ...page);
      gl.uniform3f(at.bar, ...mix(barRest, ink, press * strength));
      gl.uniform3f(at.edge, ...mix([0, 0, 0], ink, dark ? 0.16 : 0.3));
      gl.uniform3f(at.tint, ...(dark ? [0, 0, 0] as Rgb : ink));
      gl.uniform1f(at.zoom, 1 + (ZOOM - 1) * Math.max(0, grow.value));
      gl.uniform1f(at.dpr, dpr);
      gl.uniform1f(at.strength, strength);
      gl.uniform1f(at.lift, grow.value);
      gl.uniform1f(at.stretch, stretch.value);
      gl.uniform1f(at.dark, dark ? 1 : 0);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      indicator.dataset.glass = "";
      // Shadow: deeper and softer the higher the glass, a little more while it moves.
      const height3d = Math.max(0, grow.value) * (1 + speed * 0.4);
      indicator.style.filter = `drop-shadow(0 ${(6 * height3d).toFixed(2)}px ${(16 * height3d).toFixed(2)}px rgb(0 0 0 / ${((dark ? 0.05 : 0.12) * height3d).toFixed(3)}))`;
    };
    start.current = () => { void paint(); if (!frame) frame = requestAnimationFrame(tick); };
    void paint();
    return () => { alive = false; cancelAnimationFrame(frame); settle(); start.current = () => {}; };
  }, []);

  useEffect(() => { if (lifted) start.current(); }, [lifted]);
  return <canvas ref={canvas} className="tab-lens-glass" aria-hidden="true" />;
}
