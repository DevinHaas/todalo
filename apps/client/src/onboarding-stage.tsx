// The onboarding stage (.scratch/onboarding/redesign-spec.md): the form floats over the landing
// footer's shader, with a small black-and-white scene of todalo per step around it. Shared by
// the lab (onboarding.html) and the real setup flow. Motion is GSAP: the logo draws itself in,
// steps blur-fade, scene pieces arrive one by one and drift, the backdrop shifts per step.
import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from "react";
import gsap from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { useGSAP } from "@gsap/react";
import { Bot, CalendarDays, Check, Hash, Inbox, Mic, Moon, Search, Sun } from "lucide-react";
// ponytail: like footer-lab, the stage reaches into apps/web for the one shader both sides share.
import { footerShaderDefaults, mountFooterShader, type FooterShaderParams, type FooterVariant } from "../../web/components/landing/footer-shader";
import type { LineArt } from "./onboarding-art";
import "./onboarding-stage.css";

gsap.registerPlugin(DrawSVGPlugin, useGSAP);

export const stillMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const subscribeDark = (change: () => void) => {
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
};
export const useDark = () => useSyncExternalStore(subscribeDark, () => document.documentElement.classList.contains("dark"), () => false);

// --- Backdrop ---------------------------------------------------------------------------

/** `darkIntensity`: the inverted fog reads much stronger on a dark page, so it gets its own, lower amount. */
export interface BackdropTuning { variant: FooterVariant; intensity: number; darkIntensity: number; speed: number }
export const backdropDefaults: BackdropTuning = { variant: "mist", intensity: 0.42, darkIntensity: 0.18, speed: 1 };

/** Where the ink rises to on each step (0 top … 1 bottom): the scene "travels" as you go. */
const edgeFor = (index: number) => 0.9 - (index % 4) * 0.035 - Math.min(index, 6) * 0.01;

/** The footer shader, full screen: page colour above, a fog of ink rising from the bottom. */
export function Backdrop({ index, tuning = backdropDefaults, visible = true }: { index: number; tuning?: BackdropTuning; visible?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const dark = useDark();
  const live = useRef<FooterShaderParams>({ ...footerShaderDefaults, height: 0, edge: edgeFor(0), softness: 0.3, scale: 1.6, pull: 0.5, radius: 220, grain: 0.6 });
  live.current.variant = tuning.variant;
  live.current.speed = tuning.speed;
  live.current.invert = dark ? 1 : 0;
  useEffect(() => mountFooterShader(canvas.current!, () => live.current), []);
  useGSAP(() => {
    gsap.to(live.current, { edge: edgeFor(index), scale: 1.6 + (index % 3) * 0.25, duration: stillMotion() ? 0 : 1.4, ease: "sine.inOut", overwrite: true });
  }, { dependencies: [index] });
  return <div className="ob-backdrop" aria-hidden style={{ opacity: visible ? (dark ? tuning.darkIntensity : tuning.intensity) : 0 }}>
    <canvas ref={canvas} />
  </div>;
}

// --- Line art (logo, bonsai) ---------------------------------------------------------------

interface Growth { from: number; start: number; dur: number }
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * How each slice grows, like a tree rather than a reveal: the pot settles first (each slice from
 * its middle), then the trunk climbs row by row and every slice grows out from where the trunk
 * crosses its row, at a steady pace, so far branches finish last. Starts and durations in seconds.
 */
export function growthPlan(art: LineArt): Growth[] {
  const rows = [...new Set(art.lines.map(([, , y]) => y))].sort((a, b) => b - a); // bottom first
  const isPot = (y: number) => art.lines.some(([x1, x2, ly]) => ly === y && x2 - x1 > art.w * 0.45);
  const potRows = rows.findIndex((y) => !isPot(y));
  const pot = potRows < 0 ? rows.length : potRows;
  const away = ([x1, x2]: [number, number, number], x: number) => x < x1 ? x1 - x : x > x2 ? x - x2 : 0;
  const plan: Growth[] = art.lines.map(() => ({ from: 0.5, start: 0, dur: 0.3 }));
  let trunk = art.w / 2;
  rows.forEach((y, row) => {
    const slices = art.lines.map((line, index) => ({ line, index })).filter(({ line }) => line[2] === y);
    if (row < pot) { slices.forEach(({ index }) => (plan[index] = { from: 0.5, start: row * 0.05, dur: 0.32 })); return; }
    // The trunk follows the nearest narrow slice upward; in the canopy it holds its line.
    const nearest = slices.reduce((best, each) => away(each.line, trunk) < away(best.line, trunk) ? each : best);
    if (nearest.line[1] - nearest.line[0] < art.w * 0.3) trunk += ((nearest.line[0] + nearest.line[1]) / 2 - trunk) * 0.8;
    const climb = pot * 0.05 + 0.12 + (row - pot) * 0.075;
    slices.forEach(({ line: [x1, x2], index }) => {
      const reach = Math.max(trunk - x1, x2 - trunk, 0) / art.w;
      plan[index] = { from: clamp01((trunk - x1) / Math.max(1, x2 - x1)), start: climb + (away([x1, x2, y], trunk) / art.w) * 0.9, dur: 0.22 + reach * 1.1 };
    });
  });
  return plan;
}

/** A LineArt as SVG: every slice is its own <line> (with its growth), so it can be drawn in with DrawSVG. */
export function LineArtSvg({ art, className, label, style, ...rest }: { art: LineArt; className?: string; label?: string; style?: CSSProperties } & Record<`data-${string}`, string | boolean | undefined>) {
  const plan = growthPlan(art);
  return <svg viewBox={`0 0 ${art.w} ${art.h}`} className={className} style={style} fill="none" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} {...rest}>
    <g stroke="currentColor" strokeWidth={art.stroke} strokeLinecap="round">
      {art.lines.map(([x1, x2, y], index) => <line key={index} x1={x1} y1={y} x2={x2} y2={y}
        data-from={plan[index]!.from.toFixed(3)} data-start={plan[index]!.start.toFixed(3)} data-dur={plan[index]!.dur.toFixed(3)} />)}
    </g>
  </svg>;
}

/** Grows the slices of a LineArtSvg like a tree (growthPlan), `speed` × its natural pace. */
export function drawLines(svg: Element | null, { speed = 1, delay = 0 }: { speed?: number; delay?: number } = {}) {
  if (!svg) return gsap.timeline();
  if (stillMotion()) return gsap.timeline().fromTo(svg, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, delay });
  const lines = svg.querySelectorAll<SVGLineElement>("line");
  // Hidden until their turn: a zero-length stroke with round caps would show as a dot.
  const tl = gsap.timeline({ delay }).set(lines, { opacity: 0 }, 0).set(svg, { autoAlpha: 1 }, 0);
  lines.forEach((line) => {
    const from = `${Number(line.dataset.from ?? 0.5) * 100}%`;
    const at = Number(line.dataset.start ?? 0) / speed;
    tl.set(line, { opacity: 1 }, at)
      .fromTo(line, { drawSVG: `${from} ${from}` }, { drawSVG: "0% 100%", duration: Number(line.dataset.dur ?? 0.4) / speed, ease: "power1.out", immediateRender: false }, at);
  });
  return tl;
}

// --- Intro ------------------------------------------------------------------------------

/**
 * The logo draws itself in, holds a beat, then flies into the stage's `[data-intro-target]`
 * while the cover fades. A click skips it; reduced motion is a plain fade.
 */
export function Intro({ art, onDone }: { art: LineArt; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const timelines = useRef<gsap.core.Timeline[]>([]);
  useGSAP(() => {
    const logo = root.current!.querySelector("svg")!;
    const cover = root.current!;
    if (stillMotion()) { timelines.current = [gsap.timeline({ onComplete: onDone }).to(cover, { autoAlpha: 0, duration: 0.3, delay: 0.2 })]; return; }
    // Draw, breathe, then fly: the flight is measured when it starts (the stage has laid out by then).
    const fly = () => {
      const target = document.querySelector("[data-intro-target]");
      const from = logo.getBoundingClientRect();
      const to = target?.getBoundingClientRect();
      const tl = gsap.timeline({ onComplete: onDone });
      if (to && to.width) tl.to(logo, {
        x: to.left + to.width / 2 - (from.left + from.width / 2),
        y: to.top + to.height / 2 - (from.top + from.height / 2),
        scale: to.width / from.width, duration: 0.85, ease: "expo.inOut",
      });
      else tl.to(logo, { autoAlpha: 0, duration: 0.4 });
      tl.to(cover, { backgroundColor: "rgba(0,0,0,0)", duration: 0.6, ease: "sine.inOut" }, 0.25);
      timelines.current.push(tl);
    };
    timelines.current = [gsap.timeline({ onComplete: fly })
      .add(drawLines(logo, { speed: 1.4 }))
      .to(logo, { scale: 1.04, duration: 0.25, ease: "sine.out" }, "-=0.1")
      .to(logo, { scale: 1, duration: 0.3, ease: "sine.in" })];
  }, { scope: root });
  // A click skips: finish the draw (which starts the flight), then the flight.
  const skip = () => { timelines.current[0]?.progress(1); timelines.current.at(-1)?.progress(1); };
  return <div ref={root} className="ob-intro" onClick={skip}>
    <LineArtSvg art={art} className="ob-intro-logo" style={{ visibility: "hidden" }} label="todalo" />
  </div>;
}

// --- Step motion --------------------------------------------------------------------------

/**
 * Animates a step in (deps change) and hands back `leave()` to animate it out before the
 * state moves on. Content is `.ob-in` (blur-fade, staggered), scene pieces `.ob-item`
 * (rise out of depth, then drift until the step leaves).
 */
export function useStepMotion(scope: RefObject<HTMLElement | null>, key: string, direction: 1 | -1, ready: boolean) {
  const { contextSafe } = useGSAP(() => {
    if (!ready) return;
    const still = stillMotion();
    const content = gsap.utils.toArray<HTMLElement>(".ob-in");
    const items = gsap.utils.toArray<HTMLElement>(".ob-item");
    if (still) { gsap.fromTo([...content, ...items], { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.25 }); return; }
    gsap.fromTo(content, { autoAlpha: 0, y: 14 * direction, filter: "blur(8px)" },
      { autoAlpha: 1, y: 0, filter: "blur(0px)", duration: 0.55, ease: "power3.out", stagger: 0.05, clearProps: "filter" });
    gsap.fromTo(items, { autoAlpha: 0, y: 40, scale: 0.94, filter: "blur(10px)" },
      { autoAlpha: 1, y: 0, scale: 1, filter: "blur(0px)", duration: 0.9, ease: "expo.out", stagger: 0.08, delay: 0.12, clearProps: "filter" });
    // Never fully still: each piece floats on its own slow loop.
    items.forEach((item, index) => {
      const float = item.querySelector<HTMLElement>(".ob-float");
      if (float) gsap.to(float, { y: index % 2 ? 7 : -7, rotation: index % 2 ? 0.6 : -0.6, duration: 3.6 + (index % 3) * 0.7, ease: "sine.inOut", yoyo: true, repeat: -1, delay: index * 0.2 });
    });
    // Line art draws itself in with the step.
    gsap.utils.toArray<SVGElement>(".ob-draw").forEach((svg) => drawLines(svg, { delay: 0.15, speed: 0.85 }));
  }, { scope, dependencies: [key, ready], revertOnUpdate: true });

  const leave = contextSafe((to: 1 | -1) => new Promise<void>((resolve) => {
    if (stillMotion()) return resolve();
    const els = gsap.utils.toArray<HTMLElement>(".ob-in, .ob-item", scope.current);
    gsap.to(els, { autoAlpha: 0, y: -10 * to, filter: "blur(6px)", duration: 0.24, ease: "power2.in", stagger: 0.015, overwrite: true, onComplete: resolve });
  }));
  return leave;
}

// --- Chrome -------------------------------------------------------------------------------

export function StepDots({ count, index }: { count: number; index: number }) {
  return <div className="ob-dots" role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={count} aria-valuenow={index + 1}>
    {Array.from({ length: count }, (_, at) => <span key={at} data-active={at === index || undefined} data-done={at < index || undefined} />)}
  </div>;
}

// --- Scenes -------------------------------------------------------------------------------

export interface SceneState {
  name: string;
  goals: string[];
  source: string | null;
  app: string | null;
  rituals: { kind: string; label: string; when: string; time: string; on: boolean }[];
}

/** A floating piece: `.ob-item` takes the entrance, `.ob-float` the drift, the card its state. */
function Piece({ at, children, className = "" }: { at: CSSProperties; children: ReactNode; className?: string }) {
  return <div className="ob-item" style={at}><div className="ob-tilt"><div className={`ob-float ob-card ${className}`}>{children}</div></div></div>;
}
const left = (top: string, offset = 0, tilt = 14): CSSProperties => ({ top, right: `calc(50% + ${270 + offset}px)`, "--tilt": `${tilt}deg` } as CSSProperties);
const right = (top: string, offset = 0, tilt = -14): CSSProperties => ({ top, left: `calc(50% + ${270 + offset}px)`, "--tilt": `${tilt}deg` } as CSSProperties);

function TaskRow({ title, done, meta }: { title: string; done?: boolean; meta?: string }) {
  return <div className="ob-task" data-done={done || undefined}>
    <span className="ob-check">{done && <Check />}</span><span className="ob-task-title">{title}</span>{meta && <span className="ob-task-meta">{meta}</span>}
  </div>;
}

const goalTasks: Record<string, string> = {
  work: "Send the Q3 report to Anna", routines: "Stretch for 10 minutes", planning: "Plan next week", goals: "Run 5k, week 3",
  capture: "Idea: a weekend market stall", calm: "Brain dump before bed", studies: "Read chapter 4", home: "Book the plumber",
};

function WelcomeScene() {
  return <>
    <Piece at={left("18%", 10)}><TaskRow title="Call the dentist" meta="10:00" /><TaskRow title="Buy oat milk" done /></Piece>
    <Piece at={left("52%", 60, 18)} className="ob-wave"><Mic /><span className="ob-bars">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)}</span></Piece>
    <Piece at={right("22%", 30)} className="ob-block"><span>09:30</span><strong>Deep work</strong><small>Season goal · Launch</small></Piece>
    <Piece at={right("56%", -10, -18)} className="ob-ritual"><Sun /><div><strong>Morning check-in</strong><small>Two minutes to plan today</small></div></Piece>
  </>;
}

function GoalsScene({ goals }: { goals: string[] }) {
  const picked = goals.slice(0, 4);
  return <>
    <Piece at={left("20%", 0, 12)} className="ob-list">
      <header><strong>Today</strong><span>{picked.length || 3}</span></header>
      {picked.length
        ? picked.map((goal, index) => <div key={goal} className="ob-row-in"><TaskRow title={goalTasks[goal] ?? goal} done={index === 0} /></div>)
        : ["", "", ""].map((_, index) => <div key={index} className="ob-placeholder" />)}
    </Piece>
    <Piece at={right("30%", 20)} className="ob-toast"><span className="ob-check" data-on><Check /></span><div><strong>Done</strong><small>{picked[0] ? goalTasks[picked[0]] : "Your first task"}</small></div></Piece>
  </>;
}

const sourceCards: { keys: string[]; at: CSSProperties; body: ReactNode; className?: string }[] = [
  { keys: ["friend"], at: left("14%", 20, 12), className: "ob-bubble", body: <><small>Mia</small><p>you need todalo. trust me</p></> },
  { keys: ["google"], at: right("12%", 10), className: "ob-result", body: <><small>todalo.app</small><strong>todalo · Plan your season</strong><p>A calm to-do app with rituals and a coach.</p></> },
  { keys: ["ai_assistant"], at: left("44%", 70, 16), className: "ob-bubble ob-ai", body: <><small><Bot /> Assistant</small><p>For a calm planner, try todalo.</p></> },
  { keys: ["youtube", "tiktok", "instagram", "x", "reddit"], at: right("40%", 60, -16), className: "ob-post", body: <><small>@sam.plans</small><p>finally a to-do app that feels quiet</p></> },
  { keys: ["app_store", "product_hunt"], at: left("70%", -10, 10), className: "ob-store", body: <><strong>todalo</strong><small>★★★★★ · Productivity</small></> },
  { keys: ["podcast"], at: right("68%", 0, -10), className: "ob-pod", body: <><small>Ep. 42</small><strong>Planning in seasons</strong></> },
];

function SourceScene({ source }: { source: string | null }) {
  return <>{sourceCards.map((card, index) => <Piece key={index} at={card.at} className={`ob-source ${card.className ?? ""}`}>
    <div className="ob-source-body" data-picked={source ? card.keys.includes(source) || undefined : undefined} data-dim={source && !card.keys.includes(source) ? true : undefined}>{card.body}</div>
  </Piece>)}</>;
}

export const importApps: { value: string; label: string; logo?: string }[] = [
  { value: "todoist", label: "Todoist", logo: "/onboarding/logos/todoist.webp" }, { value: "things", label: "Things" }, { value: "ticktick", label: "TickTick" },
  { value: "apple_reminders", label: "Apple Reminders", logo: "/onboarding/logos/apple-reminders.webp" }, { value: "notion", label: "Notion", logo: "/onboarding/logos/notion.svg" },
  { value: "google_tasks", label: "Google Tasks" }, { value: "microsoft_todo", label: "Microsoft To Do", logo: "/onboarding/logos/microsoft-todo.svg" },
];
export function AppMark({ value, size = 20 }: { value: string; size?: number }) {
  const app = importApps.find((each) => each.value === value);
  return app?.logo ? <img className="ob-appmark" src={app.logo} alt="" width={size} height={size} />
    : <span className="ob-appmark ob-monogram" style={{ width: size, height: size, fontSize: size * 0.5 }}>{(app?.label ?? "?")[0]}</span>;
}

/** A time of day as a point on the day's arc (centre 100,100, radius 90): 06:00 left … 22:00 right. */
function onArc(time: string) {
  const [h = 8, m = 0] = time.split(":").map(Number);
  const t = clamp01((h + m / 60 - 6) / 16);
  return { cx: 100 - 90 * Math.cos(Math.PI * t), cy: 100 - 90 * Math.sin(Math.PI * t) };
}

function RitualsScene({ rituals }: { rituals: SceneState["rituals"] }) {
  const first = rituals.find((each) => each.on);
  return <>
    <Piece at={right("16%", 10, -12)} className="ob-arc">
      <svg viewBox="0 0 200 106" aria-hidden><path d="M10 100 A90 90 0 0 1 190 100" />
        {rituals.filter((each) => each.on).map((each) => <circle key={each.kind} className="ob-mark-dot" r="3.5" {...onArc(each.time)} />)}
        <circle className="ob-sun" r="7" {...onArc(first?.time ?? "08:00")} /></svg>
      <div><Sun /><span>Your day</span><Moon /></div>
    </Piece>
    {rituals.map((ritual, index) => <Piece key={ritual.kind} at={left(`${16 + index * 22}%`, index * 30, 14)} className="ob-ritual">
      <div className="ob-ritual-body" data-on={ritual.on || undefined}><span className="ob-dot" /><div><strong>{ritual.label}</strong><small>{ritual.when}</small></div></div>
    </Piece>)}
  </>;
}

function ReadyScene() {
  return <>
    <Piece at={left("22%", 10, 12)} className="ob-getting">
      <header><svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" pathLength={100} strokeDasharray="14 100" /></svg><div><strong>Getting started</strong><small>1 of 7 done</small></div></header>
      <TaskRow title="Set up todalo" done /><TaskRow title="Add a task" /><TaskRow title="Check off a task" />
    </Piece>
    <Piece at={right("34%", 30, -14)} className="ob-toast"><span className="ob-check" data-on><Check /></span><div><strong>All set</strong><small>See you in Today</small></div></Piece>
  </>;
}

export function Scene({ step, state }: { step: string; state: SceneState }) {
  return <div className="ob-scene" aria-hidden>
    {step === "welcome" && <WelcomeScene />}
    {step === "goals" && <GoalsScene goals={state.goals} />}
    {step === "source" && <SourceScene source={state.source} />}
    {step === "rituals" && <RitualsScene rituals={state.rituals} />}
    {step === "ready" && <ReadyScene />}
  </div>;
}

// --- App preview ("Make it yours") ------------------------------------------------------------

/**
 * A slice of todalo as it will look: sidebar, Today and the day's calendar, drawn only with the
 * app's theme tokens, so a design applied to an ancestor (or the root) repaints it live.
 * `wallpaper` shows behind it when the design uses the image background.
 */
export function AppPreview({ wallpaper, className = "" }: { wallpaper: string | null; className?: string }) {
  const tasks = [
    { title: "Plan the week ahead", meta: "Weekly review", p: 1 }, { title: "Send the Q3 report to Anna", meta: "Work", p: 2 },
    { title: "Water the bonsai", meta: "Home", done: true }, { title: "Call Mia about the trip", meta: "18:00" }, { title: "Read chapter 4", meta: "Studies" },
  ];
  const events = [{ at: 0, len: 1.5, title: "Deep work", sub: "Launch season" }, { at: 2, len: 1, title: "Lunch with Sam" }, { at: 3.5, len: 0.75, title: "Morning check-in moved", soft: true }];
  return <div className={`ob-preview ${className}`} aria-hidden style={wallpaper ? { backgroundImage: `url("${wallpaper}")` } : undefined} data-wallpaper={wallpaper ? "" : undefined}>
    <aside className="ob-preview-side">
      <div className="ob-preview-me"><span />Devin</div>
      <div className="ob-preview-nav"><Search />Search</div>
      <div className="ob-preview-nav"><Inbox />Inbox<small>4</small></div>
      <div className="ob-preview-nav" data-on><CalendarDays />Today<small>5</small></div>
      <div className="ob-preview-nav"><CalendarDays />Upcoming</div>
      <p>Projects</p>
      {["Launch", "Home", "Studies"].map((name) => <div key={name} className="ob-preview-nav"><Hash />{name}</div>)}
    </aside>
    <section className="ob-preview-page">
      <div className="ob-preview-today">
        <h4>Today <small>Thu 27 Nov</small></h4>
        {tasks.map((task) => <div key={task.title} className="ob-preview-task" data-done={task.done || undefined} data-p={task.p}>
          <span className="ob-preview-circle">{task.done && <Check />}</span><span>{task.title}<small>{task.meta}</small></span>
        </div>)}
        <button type="button" tabIndex={-1} className="ob-preview-add">+ Add task</button>
      </div>
      <div className="ob-preview-cal">
        <h5>Calendar</h5>
        {["09", "10", "11", "12", "13"].map((hour) => <div key={hour} className="ob-preview-hour"><small>{hour}:00</small></div>)}
        {events.map((event) => <div key={event.title} className="ob-preview-event" data-soft={event.soft || undefined} style={{ top: `calc(28px + ${event.at} * 44px)`, height: `calc(${event.len} * 44px - 4px)` }}>
          <strong>{event.title}</strong>{event.sub && <small>{event.sub}</small>}
        </div>)}
      </div>
    </section>
  </div>;
}
