// The liquid Coach button (liquid.ts draws it). Closed, a living blob rests in the
// main column's bottom-right corner; open, it flows into the Coach bar, centred as
// before, and a × droplet buds off beside it. The DOM stays the truth: the blob,
// the bar and the × are real elements the liquid chases each frame, and their
// content fades in only once the liquid has arrived. With reduced motion (or no
// WebGL) they are plain CSS shapes that fade and scale.
//
// The Coach's face (sprout.tsx) lives in the drop: a white bonsai on the red. Opening,
// it rides the liquid's leading edge into the bar, turning red as the liquid turns
// the bar's colour, and settles in the composer's slot ([data-coach-sprout-slot]).
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { X } from "lucide-react";
import { LiquidSim, cssColor, liquidDefaults, liquidRenderer, type Box, type LiquidColors, type LiquidParams } from "./liquid";
import { cn } from "./ui";
import { CoachRail, SlideIcons, slideStyle, startCapture, useCoachSlide, usePhone } from "./mobile-nav";
import { Sprout, onBrand, type SproutMood } from "./sprout-face";

/** True while the liquid draws the bar's surface: the bar drops its own background, border and shadow. */
const LiquidActive = createContext(false);
export const useLiquidActive = () => useContext(LiquidActive);

const reducedMotion = {
  get: () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches,
  subscribe: (watcher: () => void) => {
    if (typeof matchMedia !== "function") return () => {};
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    query.addEventListener("change", watcher);
    return () => query.removeEventListener("change", watcher);
  },
};

const boxOf = (element: Element | null, round: boolean): Box => {
  const rect = element?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 };
  const w = rect.width / 2, h = rect.height / 2;
  const radius = round ? Math.min(w, h) : parseFloat(element ? getComputedStyle(element).borderTopLeftRadius : "0") || 0;
  return { x: rect.left + w, y: rect.top + h, w, h, r: radius };
};

/** The tokens the liquid paints with; a change in any (mode, accent, design) repaints it. */
const themeTokens = () => {
  const style = getComputedStyle(document.documentElement);
  return ["--color-brand", "--color-background", "--color-border"].map(token => style.getPropertyValue(token)) as [string, string, string];
};

const themeColors = (blob: string, [brand, background, border] = themeTokens()): LiquidColors => {
  const bar = cssColor(background);
  // The glint: a cool silver on a light bar (white would vanish), white on a dark one.
  const light = bar[0] * 0.3 + bar[1] * 0.59 + bar[2] * 0.11 > 0.5;
  return { blob: cssColor(blob || brand), bar, line: cssColor(border), shine: light ? [0.62, 0.68, 0.84] : [1, 1, 1] };
};

/**
 * The bar's content lives inside the liquid: clipped to the liquid's current outline
 * (so it is revealed as the liquid spreads over it, and gathered up as it leaves),
 * and only visible once the liquid has turned the bar's colour.
 */
const clipTo = (element: HTMLElement, sim: LiquidSim, to: Box) => {
  const { body } = sim;
  if (!body) { element.style.clipPath = "inset(50%)"; element.style.opacity = "0"; return; }
  const w = body.w * (1 + body.j), h = body.h * (1 - body.j);
  const top = body.y - h - (to.y - to.h), bottom = to.y + to.h - (body.y + h);
  const left = body.x - w - (to.x - to.w), right = to.x + to.w - (body.x + w);
  const settled = sim.phase === "open" && Math.max(Math.abs(top), Math.abs(bottom), Math.abs(left), Math.abs(right)) < 0.5;
  element.style.clipPath = settled ? "" : `inset(${top}px ${right}px ${bottom}px ${left}px round ${Math.min(body.r, w, h)}px)`;
  element.style.opacity = String(Math.max(0, Math.min(1, (body.mix - 0.4) / 0.5)));
};

/** The face's seat in the composer. Without the liquid it draws the face itself; with it, the rider sits here. */
export function CoachSproutSlot({ mood }: { mood: SproutMood }) {
  const active = useLiquidActive();
  return <span data-coach-sprout-slot="" className="flex size-control shrink-0 items-center justify-center">{!active && <Sprout size={22} mood={mood} />}</span>;
}

/** The face in the drop is 32px; in the composer's slot, 22px. */
const RIDER = 32, SEATED = 22;

/**
 * The face rides the liquid: in the drop while it rests, on the leading edge of the
 * liquid that flows out, then in the composer's slot. It turns from white to red as
 * the liquid turns the bar's colour. On the phone the closed drop is the + button,
 * so the face only shows while the Coach is out.
 */
const ride = (element: HTMLElement, sim: LiquidSim, to: Box, slot: Element | null, phone: boolean) => {
  const { body, home } = sim;
  let x = home.x, y = home.y, mix = 0;
  if (body) {
    const seat = slot ? boxOf(slot, false) : null;
    mix = Math.max(0, Math.min(1, body.mix));
    // The seat's place in the bar: its offset from the bar's left edge and from its middle.
    const dx = seat ? seat.x - (to.x - to.w) : RIDER * 0.75, dy = seat ? seat.y - to.y : 0;
    x = body.x - body.w * (1 + body.j) + dx;
    y = body.y + dy * mix;
  }
  const scale = 1 + (SEATED / RIDER - 1) * mix;
  element.style.transform = `translate(${x - RIDER / 2}px, ${y - RIDER / 2}px) scale(${scale})`;
  element.style.opacity = phone && !body ? "0" : "1";
  const red = mix > 0.55;
  element.style.setProperty("--sprout-tree", red ? "var(--color-brand)" : "#fff");
  element.style.setProperty("--sprout-eye", red ? "var(--color-foreground)" : "#202020");
};

export function LiquidCoach({ open, onOpenChange, onSlideRelease, params = liquidDefaults, mood = "idle", docked, children }: {
  open: boolean;
  /** What the Coach is doing: its face shows it. */
  mood?: SproutMood;
  /** `slid`: the phone's slide opened it, with the finger still down. */
  onOpenChange(open: boolean, slid?: boolean): void;
  /** The phone: the finger let go after a slide opened the Coach. */
  onSlideRelease?: () => void;
  params?: LiquidParams;
  /** Shown beside the blob while closed (the pending changes, so they are never hidden). */
  docked?: ReactNode;
  /** The bar. Its `[data-liquid-target]` element is the surface the liquid becomes. */
  children: ReactNode;
}) {
  const reduced = useSyncExternalStore(reducedMotion.subscribe, reducedMotion.get, () => false);
  const [failed, setFailed] = useState(false);
  const active = !reduced && !failed;
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const blob = useRef<HTMLButtonElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const rider = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const live = useRef({ open, params, phone });
  live.current = { open, params, phone };
  // The phone: the blob is the + button. A tap adds a task; sliding it left along its rail
  // turns the + into the Coach and the liquid buds out from where the finger let it go.
  // Open, it is the × (a tap closes). The liquid follows the button's box, so it rides along.
  const slide = useCoachSlide({ onTap: () => open ? onOpenChange(false) : startCapture(), onCommit: () => onOpenChange(true, true), onRelease: onSlideRelease, enabled: !open });

  useEffect(() => {
    if (!active || !canvas.current || !host.current) return;
    const root = host.current;
    let renderer: ReturnType<typeof liquidRenderer>;
    try { renderer = liquidRenderer(canvas.current); } catch (error) { console.error(error); renderer = null; }
    if (!renderer) { setFailed(true); return; }
    const target = () => bar.current?.querySelector<HTMLElement>("[data-liquid-target]") ?? null;
    const targets = () => ({ blob: boxOf(blob.current, true), bar: boxOf(target() ?? bar.current, false) });
    const sim = new LiquidSim(live.current.params, targets());
    if (import.meta.env.DEV) Object.assign(window, { liquid: sim });
    let colors = themeColors(live.current.params.blobColor), colorKey = "";
    // The tokens are read when the theme can have changed (mode and design repaint <html>'s class
    // and style; custom CSS is a <style> in <head>), not per frame: reading computed style right
    // after a DOM change forces a style recalc of the whole page.
    let tokens = themeTokens();
    const retheme = new MutationObserver(() => { tokens = themeTokens(); });
    retheme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    retheme.observe(document.head, { childList: true, subtree: true, characterData: true });
    let last = performance.now(), time = 0, frame = 0, lap = 0, hidden = false;
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 20);
      last = now;
      const { params, open } = live.current;
      // The theme (dark mode, the accent, the design) or the blob colour changed: new colours.
      const key = params.blobColor + tokens.join("|");
      if (key !== colorKey) { colors = themeColors(params.blobColor, tokens); colorKey = key; }
      sim.params = params;
      const boxes = targets();
      // Hidden (the phone's task sheet sets display: none): the boxes collapse to the screen's
      // corner. Hold still, and land in place when it shows again instead of flowing in from there.
      if (!boxes.blob.w) { hidden = true; frame = requestAnimationFrame(tick); return; }
      if (hidden) { hidden = false; sim.snap(boxes); }
      sim.setTargets(boxes);
      sim.setOpen(open);
      // Speed scales simulated time, so everything stays in proportion (the shine keeps real time).
      const simulated = dt * Math.max(params.speed, 0.05);
      sim.step(simulated);
      time += simulated * params.wobbleSpeed;
      lap = (lap + dt / Math.max(params.shineLap, 0.5)) % 1;
      const arrival = sim.arrival();
      renderer.draw(sim.shapes(), params, colors, time, { bar: boxes.bar, shine: params.shine * arrival, phase: lap });
      root.style.setProperty("--liquid-bar", arrival.toFixed(3));
      const element = target();
      if (element) clipTo(element, sim, boxes.bar);
      if (rider.current) ride(rider.current, sim, boxes.bar, bar.current?.querySelector("[data-coach-sprout-slot]") ?? null, live.current.phone);
      root.dataset.liquidPhase = sim.phase;
      root.dataset.liquidPinches = String(sim.pinches);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      retheme.disconnect();
      const element = target();
      if (element) { element.style.clipPath = ""; element.style.opacity = ""; }
    };
  }, [active]);

  // Closing from inside the bar hands the focus back to the button, quietly: Escape would otherwise
  // light its focus ring. Tabbing (or any later keyboard focus) shows the ring again.
  const wasOpen = useRef(open);
  useEffect(() => {
    const button = blob.current;
    if (wasOpen.current && !open && button && host.current?.contains(document.activeElement) && document.activeElement !== button) {
      button.dataset.quietFocus = "";
      button.addEventListener("blur", () => delete button.dataset.quietFocus, { once: true });
      button.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open]);

  const size = phone ? 52 : params.size * 2;
  // The bar keeps clear of the button (farther than the goo reaches, or the two would melt
  // together): centred while the column has room on both sides, else just left of the button.
  const room = size + 16 + params.goo + 16;
  const width = `min(var(--spacing-page), 100% - ${room}px)`;
  // The phone: from the tab bar's left edge to just short of the × (a gap as wide as the goo's reach, so the two never melt).
  const barStyle = phone ? { width: `calc(100% - ${size + params.goo}px)`, marginLeft: 0 }
    : { width: `calc(${width})`, marginLeft: `max(0px, min((100% - ${width}) / 2, 100% - ${width} - ${room}px))` };
  return <LiquidActive.Provider value={active}>
    <div ref={host} data-coach-bar="" data-liquid={active ? "on" : "off"} data-open={open || undefined} style={active ? undefined : { "--liquid-bar": open ? 1 : 0 } as CSSProperties}
      className="ui pointer-events-none sticky bottom-0 z-[25] mt-auto! -mb-6! flex pt-3 pb-(--dock-bottom)"
      onKeyDown={(event) => { if (event.key === "Escape" && open && !event.defaultPrevented) { event.preventDefault(); onOpenChange(false); } }} data-region="coach-bar">
      {/* Behind the content, above the page: the liquid. */}
      {active && <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 size-full" />}
      <div ref={bar} inert={!open} data-liquid-bar="" style={barStyle}
        className={cn("relative flex flex-col", open && "pointer-events-auto",
          !active && "origin-bottom-right transition-[opacity,scale] duration-200 ease-out", !active && !open && "scale-90")}>
        {/* The composer moves with the liquid (clipTo); what floats above it (reply, review) fades in once it has arrived. */}
        <div className={cn("flex flex-col", active && "[&>:not([data-liquid-target])]:opacity-(--liquid-bar)")} style={active ? undefined : { opacity: "var(--liquid-bar)" }}>{children}</div>
      </div>
      {/* The button stays in the corner: the Coach while closed, the × while open. */}
      <div className="absolute right-4 bottom-(--dock-bottom) flex items-center gap-3">
        {docked && <div inert={open} className={cn("transition-opacity duration-200", open ? "opacity-0" : "pointer-events-auto opacity-100")} data-liquid-docked="">{docked}</div>}
        {phone && !open && <CoachRail size={size} progress={slide.progress} phase={slide.phase} teach={slide.teach} />}
        <button ref={blob} type="button" aria-expanded={open} aria-label={open ? "Close the Coach" : phone ? "Add task" : "Open the Coach"} title={open ? "Close (Esc)" : "Coach"}
          aria-description={phone && !open ? "Slide left for the Coach" : undefined}
          {...phone ? slide.handlers : { onClick: () => onOpenChange(!open) }} data-liquid-blob="" data-phase={phone ? slide.phase : undefined} data-teach={phone && slide.teach || undefined}
          className={cn("pointer-events-auto relative flex shrink-0 items-center justify-center rounded-full text-white outline-offset-4", !active && "bg-brand shadow-popover",
            // The liquid follows the button's box, so the squeeze and the slide reshape and carry the blob too.
            phone && "coach-slide-button touch-none select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]")}
          style={{ width: size, height: size, ...phone ? slideStyle(slide.offset, slide.phase) : {} }}>
          {phone ? <SlideIcons progress={slide.progress} open={open} />
            : !active && <Sprout size={RIDER} mood={mood} style={onBrand} className={cn("absolute transition-[opacity,scale] duration-300 ease-out", open && "scale-50 opacity-0")} />}
          <X aria-hidden="true" className={cn("absolute size-5 transition-[opacity,rotate,scale] duration-300 ease-out", !open && "scale-50 -rotate-90 opacity-0")} />
        </button>
      </div>
      {/* The face, carried by the liquid (ride, each frame). */}
      {active && <div ref={rider} aria-hidden="true" className="pointer-events-none fixed top-0 left-0" style={{ width: RIDER, height: RIDER }}><Sprout size={RIDER} mood={mood} /></div>}
    </div>
  </LiquidActive.Provider>;
}
