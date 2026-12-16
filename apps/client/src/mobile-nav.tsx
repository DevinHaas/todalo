// The phone layout (max-width 767px): a bottom tab bar (Inbox, Today, Upcoming, Browse),
// Browse showing the sidebar as its page, and the + button that adds a
// task on a tap and opens the Coach when slid left (liquid-coach.tsx).
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { ChevronLeft, Plus } from "lucide-react";
import { nativeFeedback } from "./feedback";
import { useOpenSettings } from "./settings-nav";
import { Sprout, onBrand } from "./sprout-face";
import { LensGlass } from "./glass-lens";

const PHONE = "(max-width: 767px)";
const phone = {
  subscribe: (change: () => void) => { const query = window.matchMedia(PHONE); query.addEventListener("change", change); return () => query.removeEventListener("change", change); },
  get: () => window.matchMedia(PHONE).matches,
};
/** True on the phone layout (the same breakpoint as styles.css). */
export const usePhone = () => useSyncExternalStore(phone.subscribe, phone.get, () => false);

const CAPTURE = "todalo:capture";
/**
 * Opens Add task (the shell listens): the + button lives in the Coach bar while one is connected.
 * A date (ISO; Upcoming's + on a day) starts the task on that day; anything else (it is also used
 * as a click handler) leaves the date to the shell.
 */
export const startCapture = (dueDate?: unknown) => { primeKeyboard(); window.dispatchEvent(new CustomEvent(CAPTURE, { detail: typeof dueDate === "string" ? dueDate : undefined })); };
/**
 * iOS raises the keyboard only for a focus made inside the tap itself, and quick add's field
 * mounts after it. A hidden field takes the focus now (keyboard starts sliding up with the
 * sheet) and hands it to the real one, which keeps the keyboard up.
 */
export function primeKeyboard() {
  if (!matchMedia("(pointer: coarse)").matches) return;
  const primer = document.createElement("input");
  primer.setAttribute("aria-hidden", "true");
  primer.tabIndex = -1;
  // At the top, clear of the keyboard, so iOS does not pan the page to reveal it; 16px: smaller text zooms.
  primer.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none";
  document.body.append(primer);
  primer.focus({ preventScroll: true });
  // Gone once the real field takes the focus. A fixed 1s timer removed it too early on a cold
  // start (the sheet mounts later), which dropped the keyboard. The 5s fallback is for a sheet that never opens.
  primer.addEventListener("blur", () => primer.remove(), { once: true });
  setTimeout(() => primer.remove(), 5000);
}
export function useCaptureRequests(onCapture: (dueDate?: string) => void) {
  const latest = useRef(onCapture);
  latest.current = onCapture;
  useEffect(() => {
    const listener = (event: Event) => latest.current((event as CustomEvent<string | undefined>).detail);
    window.addEventListener(CAPTURE, listener);
    return () => window.removeEventListener(CAPTURE, listener);
  }, []);
}

const tabs = [["/inbox", "Inbox"], ["/today", "Today"], ["/upcoming", "Upcoming"]] as const;
const TABS = 4;
/** Which tab is lit: the three views by path; everything reached from Browse (projects, filters, goals…) is Browse. */
export function activeTab(pathname: string, browsing: boolean) {
  if (browsing) return 3;
  const index = tabs.findIndex(([path]) => pathname === path || pathname.startsWith(`${path}/`));
  return index < 0 ? 3 : index;
}
/** The tab under a dragged lens whose left edge is `x` (cells are `cell` wide). */
export const nearestTab = (x: number, cell: number) => Math.max(0, Math.min(TABS - 1, Math.round(x / cell)));

// The tab icons: solid shapes with their detail cut out (a mask), so they read at a glance and
// the lens has a body of colour to bend. The bar and the lens copy share the mask ids; both define the same mask.
const solid = { viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": true } as const;
const cut = { fill: "none", stroke: "#000", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
function Cut({ id, children }: { id: string; children: ReactNode }) {
  return <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff" />{children}</mask>;
}
const calendar = <><rect x="3" y="4.5" width="18" height="16.5" rx="4.5" /><path d="M8 2.5v3M16 2.5v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></>;
function InboxIcon() {
  return <svg {...solid}><Cut id="tab-cut-inbox"><path d="M3 13.5h5l1.2 2.4h5.6l1.2-2.4h5" {...cut} /></Cut>
    <path mask="url(#tab-cut-inbox)" d="M5.3 5.6A2.2 2.2 0 0 1 7.4 4h9.2a2.2 2.2 0 0 1 2.1 1.6L21 13v4.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5V13z" /></svg>;
}
/** A calendar showing today's date, as on iOS. */
function TodayIcon() {
  return <svg {...solid}><Cut id="tab-cut-today"><text x="12" y="17.5" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#000" fontFamily="system-ui, sans-serif">{new Date().getDate()}</text></Cut>
    <g mask="url(#tab-cut-today)">{calendar}</g></svg>;
}
function UpcomingIcon() {
  return <svg {...solid}><Cut id="tab-cut-upcoming">{[11.5, 16].flatMap(y => [7.75, 12, 16.25].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" fill="#000" />))}</Cut>
    <g mask="url(#tab-cut-upcoming)">{calendar}</g></svg>;
}
function BrowseIcon() {
  return <svg {...solid}>{[3, 13.25].flatMap(y => [3, 13.25].map(x => <rect key={`${x}-${y}`} x={x} y={y} width="7.75" height="7.75" rx="2.25" />))}</svg>;
}

const items = [["Inbox", <InboxIcon key="inbox" />], ["Today", <TodayIcon key="today" />], ["Upcoming", <UpcomingIcon key="upcoming" />], ["Browse", <BrowseIcon key="browse" />]] as const;
const lensTabs = items.map(([label, icon]) => <span key={label} className="tab">{icon}<span>{label}</span></span>);

interface Gesture { id: number; startX: number; offset: number; left: number; pad: number; cell: number; moved: boolean; over: number }

/**
 * The phone's bottom bar, after iOS 26's: the lit tab sits in a capsule. A tap lifts it into a
 * glass lens that glides to the new tab and settles; dragging along the bar carries the lens
 * under the finger (a selection haptic on each tab it crosses, the tabs beneath it tinted and
 * magnified) and lets go into the nearest tab. Tapping the lit tab scrolls its page to the top.
 * Hidden on wider screens (CSS).
 */
export function TabBar({ browsing, onBrowse, onTab }: { browsing: boolean; onBrowse: () => void; onTab: () => void }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const route = activeTab(pathname, browsing);
  // The chosen tab lights at once: closing Browse and navigating land in separate renders,
  // which would otherwise flash the page underneath on the way.
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => { if (pending === route) setPending(null); }, [pending, route]);
  const index = pending ?? route;
  const bar = useRef<HTMLElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ x: number } | null>(null);
  const [lifted, setLifted] = useState(false);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  // The lens stays lifted while it glides, then drops back into the bar.
  const lift = () => { setLifted(true); clearTimeout(settle.current); settle.current = setTimeout(() => setLifted(false), 340); };
  const open = (next: number) => { setPending(next); if (next === 3) onBrowse(); else { navigate(tabs[next][0]); onTab(); } };
  const choose = (next: number) => {
    // A page reached from Browse (Profile, a project) lights Browse too: tapping it goes back to Browse.
    if (next === index && (next < 3 || browsing)) { if (next < 3) window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    nativeFeedback.play("tabChanged");
    lift();
    open(next);
  };
  const end = (event: ReactPointerEvent, cancel: boolean) => {
    const current = gesture.current;
    if (!current || current.id !== event.pointerId) return;
    gesture.current = null;
    if (!current.moved) return;
    setDrag(null);
    lift();
    if (!cancel && current.over !== index) open(current.over);
  };
  return <nav ref={bar} className="tab-bar" aria-label="Tabs" data-region="tab-bar" data-lifted={lifted || drag ? "" : undefined} data-dragging={drag ? "" : undefined}
    style={{ "--tab-index": index, ...drag ? { "--lens-x": `${drag.x}px` } : {} } as CSSProperties}
    onPointerDown={(event) => {
      if (event.button !== 0 || !bar.current) return;
      const rect = bar.current.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(bar.current).paddingLeft);
      const cell = (rect.width - pad * 2) / TABS;
      const lensLeft = rect.left + pad + index * cell;
      // Grabbed on the lens: it keeps its place under the finger. Elsewhere it jumps to the finger.
      const offset = event.clientX >= lensLeft && event.clientX <= lensLeft + cell ? event.clientX - lensLeft : cell / 2;
      gesture.current = { id: event.pointerId, startX: event.clientX, offset, left: rect.left, pad, cell, moved: false, over: index };
      dragged.current = false;
    }}
    onPointerMove={(event) => {
      const current = gesture.current;
      if (!current || current.id !== event.pointerId) return;
      if (!current.moved) {
        if (Math.abs(event.clientX - current.startX) < 8) return;
        current.moved = dragged.current = true;
        bar.current?.setPointerCapture(event.pointerId);
      }
      const { cell, pad } = current;
      // A little give past either end, like a rubber band.
      const x = Math.max(-cell * 0.12, Math.min(cell * (TABS - 1 + 0.12), event.clientX - current.left - pad - current.offset));
      setDrag({ x });
      const over = nearestTab(x, cell);
      if (over !== current.over) { current.over = over; nativeFeedback.play("tabChanged"); }
    }}
    onPointerUp={(event) => end(event, false)}
    onPointerCancel={(event) => end(event, true)}>
    {/* The lens: the tabs again in the accent, held in place while it moves (counter-shifted, styles.css), so only
        what sits under it lights up; lifted, it swells past the bar and magnifies them like the glass it is. */}
    <span className="tab-indicator" aria-hidden="true">
      <span className="tab-lens">
        <span className="tab-lens-view"><span className="tab-lens-tabs">{lensTabs}</span></span>
      </span>
      {/* Lifted, the lens turns to liquid glass, drawn pixel by pixel over it (glass-lens.tsx). */}
      <LensGlass lifted={lifted || drag !== null} />
    </span>
    {items.map(([label, icon], at) => {
      const active = at === index;
      const click = (event: ReactMouseEvent) => { event.preventDefault(); if (!dragged.current) choose(at); };
      // Buttons, not links: iOS previews a link held down, which a slow drag along the bar would set off.
      return <button key={label} type="button" className="tab" data-active={active || undefined} onClick={click}
        {...at < 3 ? { "aria-current": active ? "page" as const : undefined } : { "aria-expanded": browsing }}>{icon}<span>{label}</span></button>;
    })}
  </nav>;
}

/** How far the + travels left to open the Coach. */
export const SLIDE_TRAVEL = 128;
const TEACH_KEY = "todalo.coach-slide-taught";
const TEACH_TIMES = 3;
/** Notches along the track: a haptic tick at each, soft at first and firmer past NEAR (a ratchet that plays back too). */
export const SLIDE_NOTCHES = 8;
const NEAR = 0.6;
/** The notch the + is past for a slide `progress` (0 at rest, SLIDE_NOTCHES at the end). */
export const slideNotch = (progress: number) => Math.max(0, Math.min(SLIDE_NOTCHES, Math.floor(progress * SLIDE_NOTCHES + 1e-9)));

/** Where the + sits for a finger `dx` from where it landed: left it follows to the end, then gives a little; right it barely moves. */
export function slideOffset(dx: number, travel = SLIDE_TRAVEL) {
  if (dx >= 0) return dx * 0.15;
  if (dx >= -travel) return dx;
  return -travel + (dx + travel) * 0.25;
}

export type SlidePhase = "idle" | "pressed" | "dragging" | "committed";
interface Slide { id: number; x: number; y: number; dragging: boolean; notch: number; done: boolean }

/**
 * The + button's gesture: a tap adds a task; sliding it left opens the Coach. The haptics trace
 * the slide: a snap as the finger lands, a tick at each of the track's notches (soft, then firmer
 * near the end, and again on the way back), a heavy thud when it reaches the end (and the Coach
 * opens from right there), and a sharp snap when the finger lets go. Let go early and it springs home. A mostly vertical move is a scroll and
 * does nothing. The first few times the app opens, `teach` nudges it once so the slide can be found.
 * Keyboard and assistive tech get the tap (a click without a pointer).
 */
export function useCoachSlide({ onTap, onCommit, onRelease, enabled = true }: {
  onTap: () => void; onCommit: () => void;
  /** After a committed slide, once the finger lets go (the Coach bar focuses its field here, so the keyboard waits for the slide to end). */
  onRelease?: () => void; enabled?: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const [phase, setPhase] = useState<SlidePhase>("idle");
  const [teach, setTeach] = useState(false);
  const slide = useRef<Slide | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settle.current), []);
  useEffect(() => {
    if (!enabled) return;
    let count = 0;
    try { count = Number(localStorage.getItem(TEACH_KEY) ?? 0); } catch { /* private mode: teach each time */ }
    if (count >= TEACH_TIMES) return;
    try { localStorage.setItem(TEACH_KEY, String(count + 1)); } catch { /* not persisted */ }
    const show = setTimeout(() => setTeach(true), 1400), hide = setTimeout(() => setTeach(false), 3000);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [enabled]);
  const home = () => { setOffset(0); setPhase("idle"); };
  return {
    offset, phase, teach,
    progress: Math.min(1, -offset / SLIDE_TRAVEL),
    handlers: {
      onPointerDown(event: ReactPointerEvent<HTMLElement>) {
        if (event.button !== 0) return;
        clearTimeout(settle.current);
        slide.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, notch: 0, done: false };
        event.currentTarget.setPointerCapture(event.pointerId);
        setTeach(false);
        setPhase("pressed");
        nativeFeedback.play("press");
      },
      onPointerMove(event: ReactPointerEvent) {
        const current = slide.current;
        if (!current || current.id !== event.pointerId || current.done) return;
        const dx = event.clientX - current.x, dy = event.clientY - current.y;
        if (!current.dragging) {
          if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx) || !enabled && Math.hypot(dx, dy) > 10) { slide.current = null; home(); return; }
          if (!enabled || dx > -6) return;
          current.dragging = true;
          setPhase("dragging");
        }
        const x = slideOffset(dx);
        setOffset(x);
        const notch = slideNotch(-x / SLIDE_TRAVEL);
        if (notch !== current.notch) {
          // The notch just crossed (on the way back, the one left behind); the end has its own thud.
          const crossed = Math.max(notch, current.notch);
          current.notch = notch;
          if (crossed < SLIDE_NOTCHES) nativeFeedback.play(crossed / SLIDE_NOTCHES >= NEAR ? "slideStepNear" : "slideStep");
        }
        if (x <= -SLIDE_TRAVEL) {
          current.done = true;
          setPhase("committed");
          nativeFeedback.play("morph");
          onCommit();
          // The Coach flows out from the end of the track; then the button glides home.
          settle.current = setTimeout(home, 260);
        }
      },
      onPointerUp(event: ReactPointerEvent) {
        const current = slide.current;
        if (!current || current.id !== event.pointerId) return;
        slide.current = null;
        nativeFeedback.play("release");
        if (current.done) { onRelease?.(); return; }
        home();
        if (!current.dragging) onTap();
      },
      onPointerCancel() { const current = slide.current; slide.current = null; if (current?.done) onRelease?.(); else home(); },
      onClick(event: ReactMouseEvent) { if (event.detail === 0) onTap(); },
      onContextMenu(event: ReactMouseEvent) { event.preventDefault(); },
    },
  };
}

/** The + button's look while sliding: it rides the finger, and its + turns into the Coach's sparkle on the way. */
export const slideStyle = (offset: number, phase: SlidePhase): CSSProperties => ({ transform: `translateX(${offset}px)`, transition: phase === "dragging" ? "none" : undefined });

/**
 * The cue behind the + (styles.css .coach-rail): at rest a small glass tab peeks out to the left
 * with the Coach's face; once the + starts sliding, it opens into the track, chevrons drifting left; dragged,
 * the face at its end grows and fills in as the + nears it.
 */
export function CoachRail({ size, progress, phase, teach }: { size: number; progress: number; phase: SlidePhase; teach: boolean }) {
  return <span aria-hidden="true" className="coach-rail" data-phase={phase} data-teach={teach || undefined}
    style={{ "--rail-size": `${size}px`, "--rail-travel": `${SLIDE_TRAVEL}px`, "--slide": progress } as CSSProperties}>
    <Sprout size={18} className="coach-rail-spark" />
    <span className="coach-rail-chevrons"><ChevronLeft /><ChevronLeft /><ChevronLeft /></span>
  </span>;
}

/** The slide's two icons on the + : the + turns away as the Coach's face turns in. */
export function SlideIcons({ progress, open }: { progress: number; open?: boolean }) {
  return <>
    <Plus aria-hidden="true" className="absolute size-6 transition-[opacity,rotate,scale] duration-300 ease-out"
      style={{ opacity: open ? 0 : 1 - progress * 1.6, rotate: `${progress * 90}deg`, scale: open ? 0.5 : 1 }} />
    {/* The Coach's face appears as the + slides toward it. */}
    <Sprout size={34} className="absolute transition-[opacity,scale] duration-300 ease-out"
      style={{ ...onBrand, opacity: open ? 0 : Math.max(0, (progress - 0.35) / 0.65), scale: 0.6 + progress * 0.4 }} />
  </>;
}

/** The + button without a Coach connected: a tap adds a task; sliding left leads to Settings › Coach to set one up. */
export function AddButton() {
  const openSettings = useOpenSettings();
  const slide = useCoachSlide({ onTap: startCapture, onCommit: () => openSettings("coach") });
  return <div className="add-fab-dock">
    <CoachRail size={52} progress={slide.progress} phase={slide.phase} teach={slide.teach} />
    <button type="button" className="add-fab" aria-label="Add task" aria-description="Slide left to set up the Coach" data-phase={slide.phase} data-teach={slide.teach || undefined}
      style={slideStyle(slide.offset, slide.phase)} {...slide.handlers}><SlideIcons progress={slide.progress} /></button>
  </div>;
}
