// Mood bonsai: the todalo logo bonsai (horizontal slices) whose canopy slices bend,
// face changes and particles react to a valence value 0..1. Shared by the mockups.
const LINES = [[377,398,33.7],[442,509,33.7],[292,586,73.1],[239,670,112.5],[190,261,151.9],[290,316,151.9],[356,705,151.9],[125,397,191.2],[448,555,191.2],[604,708,191.2],[217,304,230.6],[371,466,230.6],[516,763,230.6],[200,224,270],[384,451,270],[498,801,270],[49,286,309.4],[415,483,309.4],[679,800,309.4],[86,297,348.8],[322,337,348.8],[405,430,348.8],[610,745,348.8],[21,435,388.2],[536,853,388.2],[414,464,427.6],[484,509,427.6],[561,711,427.6],[783,815,427.6],[431,489,467],[604,642,467],[409,480,506.4],[324,439,545.8],[275,365,585.1],[247,327,624.5],[237,321,663.9],[222,633,703.3],[42.6,850.4,757.5]];
const CANOPY_Y = 440, FACE = { x: 452, y: 262 };

export const MOODS = [
  { label: "Rough", hint: "Very unpleasant" },
  { label: "Heavy", hint: "Unpleasant" },
  { label: "A bit off", hint: "Slightly unpleasant" },
  { label: "Steady", hint: "Neutral" },
  { label: "Good", hint: "Slightly pleasant" },
  { label: "Great", hint: "Pleasant" },
  { label: "Glowing", hint: "Very pleasant" },
];
export const moodIndex = v => Math.min(6, Math.round(v * 6));

/** Background tint per valence: cool dusk → paper → warm sunrise. */
export function moodTint(v) {
  const stops = [[222, 30, 88], [235, 20, 92], [40, 18, 95], [42, 55, 93], [38, 85, 88]];
  const p = v * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), t = p - i;
  const [a, b] = [stops[i], stops[i + 1]];
  const mix = k => a[k] + (b[k] - a[k]) * t;
  return { top: `hsl(${mix(0)} ${mix(1)}% ${mix(2) - 6}%)`, bottom: `hsl(${mix(0)} ${mix(1) * .5}% 98%)` };
}

const path = ([x1, x2, y], k, sag, lift = 0) => {
  if (y > CANOPY_Y) return `M${x1} ${y}H${x2}`;
  const L = x2 - x1, mx = (x1 + x2) / 2, d = -k * Math.min(L, 340) * 0.17;
  // sag: the whole canopy hangs lower at its edges when sad (distance from centre line).
  const s = sag * Math.abs(mx - 450) * 0.16 - lift * Math.abs(mx - 450) * 0.05;
  return `M${x1} ${y + d + s}Q${mx} ${y - d + s} ${x2} ${y + d + s}`;
};

function face(v) {
  const k = (v - .5) * 2, { x, y } = FACE;
  const smile = 40 * k; // mouth curvature
  const eyes = v > .82
    ? `<path d="M${x - 60} ${y - 2}q19 -26 38 0M${x + 22} ${y - 2}q19 -26 38 0" stroke-width="15"/>` // ^ ^ happy
    : v < .18
      ? `<path d="M${x - 64} ${y - 22}l34 12M${x + 64} ${y - 22}l-34 12" stroke-width="12"/><circle cx="${x - 42}" cy="${y + 4}" r="14"/><circle cx="${x + 42}" cy="${y + 4}" r="14"/>`
      : `<circle cx="${x - 42}" cy="${y - 4}" r="${15 + v * 3}"/><circle cx="${x + 42}" cy="${y - 4}" r="${15 + v * 3}"/>`;
  const blush = v > .62 ? `<g fill="var(--blush,#dc4c3e)" stroke="none" opacity="${(v - .62) * 1.6}"><ellipse cx="${x - 82}" cy="${y + 30}" rx="22" ry="12"/><ellipse cx="${x + 82}" cy="${y + 30}" rx="22" ry="12"/></g>` : "";
  const tear = v < .1 ? `<path class="tear" d="M${x - 44} ${y + 26}q-12 20 0 28q12 -8 0 -28z" fill="#7aa2d8" stroke="none"/>` : "";
  return `<g class="face" fill="currentColor" stroke="currentColor" stroke-linecap="round">${eyes}<path d="M${x - 40} ${y + 44 - smile * .3}Q${x} ${y + 44 + smile} ${x + 40} ${y + 44 - smile * .3}" fill="none" stroke-width="13"/>${blush}${tear}</g>`;
}

/** Returns SVG markup for the bonsai at valence v (0..1). */
export function bonsaiSVG(v, { faceOn = true } = {}) {
  const k = (v - .5) * 2, sag = Math.max(0, -k), lift = Math.max(0, k);
  const canopy = LINES.filter(l => l[2] <= CANOPY_Y).map(l => `<path d="${path(l, k, sag, lift)}"/>`).join("");
  const base = LINES.filter(l => l[2] > CANOPY_Y).map(l => `<path d="${path(l, 0, 0)}"/>`).join("");
  const mask = faceOn ? `<mask id="m"><rect x="-100" y="-100" width="1100" height="1000" fill="#fff"/><ellipse cx="${FACE.x}" cy="${FACE.y + 14}" rx="138" ry="98" fill="#000"/></mask>` : "";
  // falling leaves when low, rising blossoms when high
  const leaves = v < .4 ? Array.from({ length: Math.round((.4 - v) * 22) }, (_, i) =>
    `<line class="leaf" x1="0" y1="0" x2="${22 + (i % 3) * 8}" y2="0" style="--x:${120 + (i * 97) % 640}px;--y:${120 + (i * 53) % 300}px;--d:${(i * .37) % 3}s;--t:${3.4 + (i % 4) * .5}s"/>`).join("") : "";
  const blooms = v > .6 ? Array.from({ length: Math.round((v - .6) * 30) }, (_, i) =>
    `<circle class="bloom" r="${8 + (i % 3) * 3}" style="--x:${130 + (i * 89) % 620}px;--y:${60 + (i * 61) % 330}px;--d:${(i * .29) % 2.6}s"/>`).join("") : "";
  return `<svg viewBox="-60 -80 1013 880" class="bonsai" style="--sway:${(.4 + v * 2.2).toFixed(2)}deg;--speed:${(5.5 - v * 2.6).toFixed(2)}s" role="img" aria-label="Bonsai coach">
  ${mask}
  <g class="canopy" stroke="currentColor" stroke-width="14" stroke-linecap="round" fill="none" ${faceOn ? 'mask="url(#m)"' : ""}>${canopy}</g>
  <g stroke="currentColor" stroke-width="14" stroke-linecap="round" fill="none">${base}</g>
  ${faceOn ? `<g class="canopy">${face(v)}</g>` : ""}
  <g stroke="currentColor" stroke-width="12" stroke-linecap="round">${leaves}</g>
  <g fill="var(--bloom,#dc4c3e)">${blooms}</g>
</svg>`;
}

export const bonsaiCSS = `
.bonsai{overflow:visible;color:var(--ink,#121211)}
.bonsai .canopy{transform-origin:450px 700px;animation:sway var(--speed) ease-in-out infinite alternate}
@keyframes sway{from{transform:rotate(calc(var(--sway)*-1))}to{transform:rotate(var(--sway))}}
.bonsai .leaf{transform:translate(var(--x),var(--y));opacity:0;animation:fall var(--t) ease-in var(--d) infinite}
@keyframes fall{0%{opacity:0;transform:translate(var(--x),var(--y)) rotate(0)}10%{opacity:.9}100%{opacity:0;transform:translate(calc(var(--x) + 40px),690px) rotate(40deg)}}
.bonsai .bloom{transform:translate(var(--x),var(--y)) scale(0);animation:pop 2.6s ease-out var(--d) infinite}
@keyframes pop{0%{transform:translate(var(--x),var(--y)) scale(0);opacity:0}25%{transform:translate(var(--x),var(--y)) scale(1);opacity:1}100%{transform:translate(var(--x),calc(var(--y) - 90px)) scale(.4);opacity:0}}
.bonsai .tear{animation:drip 2.4s ease-in infinite}
@keyframes drip{0%,40%{transform:translateY(0);opacity:1}100%{transform:translateY(60px);opacity:0}}
@media (prefers-reduced-motion:reduce){.bonsai *{animation:none!important}}
`;
