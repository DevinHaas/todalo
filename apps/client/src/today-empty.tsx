// Today with nothing due: the onboarding's seedling grows in slice by slice (growthPlan), a red
// check pops in beside it, then the plant sways and the check floats, gently and for good.
// CSS only (styles.css .today-empty), so the onboarding's GSAP stays out of the main bundle.
import type { CSSProperties } from "react";
import { growthPlan, seedlingArt as art } from "./onboarding-art";
import { usePhone } from "./mobile-nav";

const plan = growthPlan(art);
/** The pot: the wide slices from the first one down. It stays put while the plant above it sways. */
const potTop = Math.min(...art.lines.filter(([x1, x2]) => x2 - x1 > art.w * 0.45).map(([, , y]) => y));
const grown = Math.max(...plan.map(growth => growth.start + growth.dur));
const slices = (pot: boolean) => art.lines.map(([x1, x2, y], index) => (y >= potTop) === pot && <line key={index} x1={x1} y1={y} x2={x2} y2={y}
  style={{ "--from": `${plan[index]!.from * 100}%`, "--start": `${plan[index]!.start}s`, "--dur": `${plan[index]!.dur}s` } as CSSProperties} />);

/** `finished`: tasks were done today, so it says so instead. */
export function TodayEmpty({ finished }: { finished: boolean }) {
  const phone = usePhone();
  return <div className="today-empty" style={{ "--grown": `${grown}s` } as CSSProperties}>
    <svg viewBox={`0 0 ${art.w} ${art.h}`} fill="none" aria-hidden="true" className="today-empty-art">
      <g stroke="currentColor" strokeWidth={art.stroke} strokeLinecap="round">
        <g className="today-empty-plant">{slices(false)}</g>
        <g>{slices(true)}</g>
      </g>
      <g className="today-empty-check">
        <circle cx="424" cy="118" r="46" />
        <path d="M403 119l14 14 25-28" pathLength={1} />
      </g>
    </svg>
    <h3>{finished ? "All done for today" : "A clear day ahead"}</h3>
    <p>{finished ? "Everything due today is finished." : `Tasks due today land here.${phone ? " Tap + to add one." : ""}`}</p>
  </div>;
}
