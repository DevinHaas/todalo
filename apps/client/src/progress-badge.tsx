// Progress badges in the member badge's sliced-ink look: horizontal lines that thicken
// toward the base, clipped to the tier's outline, with details engraved into them.
// Each tier is one entry in TIERS and adds one hand-made detail to the one below:
//   common     ink, a plain round edge
//   uncommon   jade ink, an engraved ring
//   rare       silver leaf, a hexagon with softened corners and an engraved inner line
//   epic       gold leaf, a soft eight-petal rosette, a double engraved line, a sheen
//   legendary  gold leaf, a scalloped seal, a beaded channel, milled ticks
// A new tier: add it to RARITIES (progress.ts) and give it an entry here.
// `variant="disc"`: a solid disc with the icon cut out of it. `variant="stamped"`: no
// disc; the icon is pressed out of the lines themselves (denser lines so the negative reads).
// Locked badges are the same medal, faint, with an outlined disc.
import { useEffect, useId, useState, type ReactNode } from "react";
import {
  CalendarCheck, CalendarDays, CalendarRange, ListTodo, Trees, Compass, Crown, Flag, Flame, Footprints, Gem, Infinity as InfinityIcon, Layers, ListChecks, Moon, MoonStar, Mountain,
  MountainSnow, NotebookPen, Repeat, Rocket, Sparkles, Sun, Sunrise, Sunset, Telescope, TreeDeciduous, TreePine, Trophy, Wheat, Zap,
  type LucideIcon,
} from "lucide-react";
import type { BadgeDefinition, Rarity } from "./progress";

const ICONS: Record<BadgeDefinition["icon"], LucideIcon> = {
  footprints: Footprints, "list-checks": ListChecks, layers: Layers, mountain: Mountain, trophy: Trophy, "tree-pine": TreePine,
  flame: Flame, "calendar-check": CalendarCheck, moon: Moon, gem: Gem, infinity: InfinityIcon, sparkles: Sparkles, repeat: Repeat,
  zap: Zap, rocket: Rocket, sunrise: Sunrise, "moon-star": MoonStar, sun: Sun, sunset: Sunset, "notebook-pen": NotebookPen,
  compass: Compass, telescope: Telescope, wheat: Wheat, flag: Flag, "mountain-snow": MountainSnow, "tree-deciduous": TreeDeciduous, crown: Crown,
  "list-todo": ListTodo, trees: Trees, "calendar-days": CalendarDays, "calendar-range": CalendarRange,
};

// ---------- Shapes (all around (50,50) in a 100 box, point up) ----------

const f = (n: number) => n.toFixed(2);
const at = (r: number, angle: number): [number, number] => [50 + r * Math.cos(angle), 50 + r * Math.sin(angle)];
const UP = -Math.PI / 2;

type Outline =
  | { kind: "circle"; r: number }
  /** `points` corners on `r`, or alternating `r`/`inner`; `round` softens each corner (0–0.5 of its sides). */
  | { kind: "polygon"; points: number; r: number; inner?: number; round: number }
  /** `lobes` arcs bulging from `r` out to `bulge`. */
  | { kind: "scallop"; lobes: number; r: number; bulge: number };

function outlinePath(shape: Outline): string {
  if (shape.kind === "circle") return `M50 ${f(50 - shape.r)} A${shape.r} ${shape.r} 0 1 1 49.99 ${f(50 - shape.r)} Z`;
  if (shape.kind === "scallop") {
    const step = (2 * Math.PI) / shape.lobes, control = 2 * shape.bulge - shape.r;
    let d = `M${at(shape.r, UP).map(f).join(" ")}`;
    for (let i = 0; i < shape.lobes; i++) {
      const [cx, cy] = at(control, UP + (i + 0.5) * step), [x, y] = at(shape.r, UP + (i + 1) * step);
      d += ` Q${f(cx)} ${f(cy)} ${f(x)} ${f(y)}`;
    }
    return `${d} Z`;
  }
  const count = shape.inner ? shape.points * 2 : shape.points;
  const corners = Array.from({ length: count }, (_, i) => at(shape.inner && i % 2 ? shape.inner : shape.r, UP + (i * 2 * Math.PI) / count));
  // Each corner becomes a short curve: in along one side, around the corner, out along the next.
  const towards = (a: [number, number], b: [number, number], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return corners.map((corner, i) => {
    const before = towards(corner, corners[(i + count - 1) % count], shape.round), after = towards(corner, corners[(i + 1) % count], shape.round);
    return `${i ? "L" : "M"}${f(before[0])} ${f(before[1])} Q${f(corner[0])} ${f(corner[1])} ${f(after[0])} ${f(after[1])}`;
  }).join(" ") + " Z";
}

/** Details cut into the lines (a mask), so they read on any surface and any material. */
type Carve =
  | { kind: "ring"; shape: Outline; width: number }
  | { kind: "ticks"; count: number; from: number; to: number; width: number };

interface Tier {
  label: string;
  /** The rarity's name in its own material (Tailwind utilities from theme.css tokens). */
  text: string;
  material: "ink" | "jade" | "silver" | "gold";
  outline: Outline;
  /** Hairline weight of the outer edge. */
  edge: number;
  carve: Carve[];
  /** Raised beads in the material, set in a carved channel. */
  beads?: { count: number; r: number; size: number };
  sheen?: boolean;
}

export const TIERS: Record<Rarity, Tier> = {
  common: { label: "Common", text: "text-muted-foreground", material: "ink", outline: { kind: "circle", r: 46 }, edge: 1.2, carve: [] },
  uncommon: {
    label: "Uncommon", text: "text-badge-uncommon", material: "jade", outline: { kind: "circle", r: 46 }, edge: 1.2,
    carve: [{ kind: "ring", shape: { kind: "circle", r: 40 }, width: 1.3 }],
  },
  rare: {
    label: "Rare", text: "text-badge-silver-3", material: "silver", outline: { kind: "polygon", points: 6, r: 48, round: 0.14 }, edge: 1.2,
    carve: [{ kind: "ring", shape: { kind: "polygon", points: 6, r: 40.5, round: 0.14 }, width: 1.2 }],
  },
  epic: {
    label: "Epic", text: "text-badge-gold-1", material: "gold", outline: { kind: "polygon", points: 8, r: 49, inner: 42, round: 0.32 }, edge: 1,
    carve: [{ kind: "ring", shape: { kind: "circle", r: 38.5 }, width: 0.9 }, { kind: "ring", shape: { kind: "circle", r: 36 }, width: 0.9 }],
    sheen: true,
  },
  legendary: {
    label: "Legendary", text: "text-badge-seal", material: "gold", outline: { kind: "scallop", lobes: 28, r: 46.2, bulge: 48.8 }, edge: 0.9,
    carve: [
      { kind: "ring", shape: { kind: "circle", r: 41 }, width: 4.4 },     // the bead channel
      { kind: "ticks", count: 72, from: 33.2, to: 36.8, width: 0.85 }, // milled edge
      { kind: "ring", shape: { kind: "circle", r: 31.8 }, width: 0.8 },   // engraved line
    ],
    beads: { count: 28, r: 41, size: 1.2 },
    sheen: true,
  },
};

export const RARITY_LABEL = Object.fromEntries(Object.entries(TIERS).map(([rarity, tier]) => [rarity, tier.label])) as Record<Rarity, string>;
export const RARITY_TEXT = Object.fromEntries(Object.entries(TIERS).map(([rarity, tier]) => [rarity, tier.text])) as Record<Rarity, string>;

function Carving({ carve }: { carve: Carve }) {
  if (carve.kind === "ring") return <path d={outlinePath(carve.shape)} fill="none" stroke="#000" strokeWidth={carve.width} strokeLinejoin="round" />;
  return <g stroke="#000" strokeWidth={carve.width} strokeLinecap="round">
    {Array.from({ length: carve.count }, (_, i) => {
      const angle = UP + (i * 2 * Math.PI) / carve.count, [x1, y1] = at(carve.from, angle), [x2, y2] = at(carve.to, angle);
      return <line key={i} x1={f(x1)} y1={f(y1)} x2={f(x2)} y2={f(y2)} />;
    })}
  </g>;
}

// The sliced-ink fill: rows from 6 to 94, thin at the top, heavy at the base.
const rows = (count: number, weight: number) => Array.from({ length: count }, (_, i) => {
  const y = 6 + i * (88 / (count - 1));
  return { y, height: weight * (0.5 + 1.35 * ((y - 6) / 88)) };
});
const ROWS = { disc: rows(27, 1), stamped: rows(35, 1.25) };
export type BadgeVariant = keyof typeof ROWS;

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

export function ProgressBadge({ badge, earned, size = 72, animate = false, variant = "disc", className }: {
  badge: Pick<BadgeDefinition, "name" | "rarity" | "icon">;
  earned: boolean;
  size?: number;
  /** The sheen on tiers that have one (big views); off with reduced motion. */
  animate?: boolean;
  variant?: BadgeVariant;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const reduced = useReducedMotion();
  const tier = TIERS[badge.rarity];
  const Icon = ICONS[badge.icon];
  const leaf = tier.material === "silver" || tier.material === "gold";
  const paint = !earned ? "var(--color-muted-foreground)"
    : leaf ? `url(#${id}-leaf)` : tier.material === "jade" ? "var(--color-badge-uncommon)" : "var(--color-foreground)";
  const paper = "var(--color-card)";
  const sheen = earned && animate && !reduced && tier.sheen;
  const outline = outlinePath(tier.outline);
  // Small badges drop the finest details (ticks and beads blur below ~56px).
  const fine = size >= 56;
  const carves: ReactNode[] = tier.carve.filter(carve => fine || carve.kind !== "ticks").map((carve, i) => <Carving key={i} carve={carve} />);

  return (
    <svg viewBox="0 0 100 100" width={size} height={size} style={{ width: size, height: size }} role="img" aria-label={`${badge.name}, ${tier.label}${earned ? "" : ", locked"}`} className={className}>
      <defs>
        <clipPath id={`${id}-shape`}><path d={outline} /></clipPath>
        <mask id={`${id}-carve`} maskUnits="userSpaceOnUse" x={0} y={0} width={100} height={100}>
          <rect width={100} height={100} fill="#fff" />
          {carves}
          {/* Stamped: the icon's strokes, a little heavier, punched out of the lines. */}
          {variant === "stamped" && <Icon x={25} y={25} width={50} height={50} strokeWidth={2.6} color="#000" />}
        </mask>
        {leaf && (
          <linearGradient id={`${id}-leaf`} gradientUnits="userSpaceOnUse" x1="8" y1="4" x2="92" y2="96">
            <stop offset="0" style={{ stopColor: `var(--color-badge-${tier.material}-1)` }} />
            <stop offset="0.45" style={{ stopColor: `var(--color-badge-${tier.material}-2)` }} />
            <stop offset="1" style={{ stopColor: `var(--color-badge-${tier.material}-3)` }} />
          </linearGradient>
        )}
        {sheen && (
          <linearGradient id={`${id}-sheen`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        )}
      </defs>

      <g opacity={earned ? 1 : 0.28}>
        {/* The sliced-ink body: clipped to the outline, details carved out. */}
        <g clipPath={`url(#${id}-shape)`} fill={paint}>
          <g mask={`url(#${id}-carve)`}>
            {ROWS[variant].map(row => <rect key={row.y} x={0} y={row.y - row.height / 2} width={100} height={row.height} />)}
          </g>
        </g>
        {/* A hairline edge so the outline reads at small sizes. */}
        <path d={outline} fill="none" stroke={paint} strokeWidth={tier.edge} strokeLinejoin="round" />
        {tier.beads && fine && (
          <g fill={paint}>
            {Array.from({ length: tier.beads.count }, (_, i) => {
              const [x, y] = at(tier.beads!.r, UP + ((i + 0.5) * 2 * Math.PI) / tier.beads!.count);
              return <circle key={i} cx={f(x)} cy={f(y)} r={tier.beads!.size} />;
            })}
          </g>
        )}
      </g>

      {/* The disc and its cut-out icon. */}
      {variant === "stamped" ? null : earned
        ? <circle cx={50} cy={50} r={26} fill={paint} stroke={paper} strokeWidth={2.5} />
        : <circle cx={50} cy={50} r={26} fill={paper} stroke="var(--color-muted-foreground)" strokeOpacity={0.45} strokeWidth={1.2} strokeDasharray="2.2 2.6" />}
      {variant === "disc" && <Icon x={36} y={36} width={28} height={28} strokeWidth={2.1} color={earned ? paper : "var(--color-muted-foreground)"} opacity={earned ? 1 : 0.6} aria-hidden />}


      {sheen && (
        <g clipPath={`url(#${id}-shape)`} style={{ mixBlendMode: "soft-light" }}>
          <rect x={-60} y={-20} width={40} height={140} fill={`url(#${id}-sheen)`} transform="rotate(20 50 50)">
            <animate attributeName="x" values="-60;140;140" keyTimes="0;0.45;1" dur="4.8s" repeatCount="indefinite" />
          </rect>
        </g>
      )}
    </svg>
  );
}
