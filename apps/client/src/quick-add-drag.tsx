import { useLayoutEffect, useRef, useState, type ComponentProps, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { fitOnScreen, snapToGuides, type Box } from "./quick-add";
import { usePhone } from "./mobile-nav";
import { cn } from "./ui";

const KEY = "todalo.quick-add.offset";
/** An add-task card's offset from its default spot, as fractions of the viewport so it survives window resizes. */
type Offset = { x: number; y: number };

function load(): Offset {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (value && typeof value === "object" && "x" in value && "y" in value && typeof value.x === "number" && typeof value.y === "number") return { x: value.x, y: value.y };
  } catch { /* unreadable: default spot */ }
  return { x: 0, y: 0 };
}

const viewport = () => ({ width: innerWidth, height: innerHeight });
const toPx = (offset: Offset) => ({ x: offset.x * innerWidth, y: offset.y * innerHeight });
const toFraction = (px: Offset) => ({ x: px.x / innerWidth, y: px.y / innerHeight });
/** Where the card would sit at its default spot: its box less the offset it's drawn at. */
function homeOf(node: HTMLElement, offset: Offset): Box {
  const box = node.getBoundingClientRect(), px = toPx(offset);
  return { left: box.left - px.x, top: box.top - px.y, width: box.width, height: box.height };
}

type Guides = { home: Box; vertical: boolean; horizontal: boolean };

/**
 * Every modal composer (composer.tsx: quick add, a calendar slot's, the Plan's): ⌘-drag anywhere on the card moves it,
 * Raycast-style. While dragging, dotted guides mark the card's edges when horizontally centred and its
 * default top; both are magnetic (snapToGuides). The spot is shared by all of them and remembered;
 * ⌘-double-click puts the card back. Kept fully on screen, also on resize. Offset via `position: relative`
 * (not a transform), so the composer's absolutely positioned popovers keep their anchors.
 * Desktop only: the phone's docked sheet is left alone.
 */
export function DraggableDialog({ ref, className, style, children, ...props }: Omit<ComponentProps<"div">, "ref"> & { ref?: RefObject<HTMLDivElement | null> }) {
  const own = useRef<HTMLDivElement>(null);
  const node = ref ?? own;
  const phone = usePhone();
  const [offset, setOffset] = useState(load);
  const [guides, setGuides] = useState<Guides | null>(null);
  const lastTap = useRef(-Infinity);

  useLayoutEffect(() => {
    if (phone) return;
    // The remembered spot came from another dialog or a bigger window: pull it back on screen (not saved).
    const fit = () => setOffset(current => {
      const element = node.current;
      if (!element) return current;
      const px = toPx(current), fitted = fitOnScreen(px, homeOf(element, current), viewport());
      return fitted.x === px.x && fitted.y === px.y ? current : toFraction(fitted);
    });
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [phone, node]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (phone || !event.metaKey || event.button !== 0) return;
    event.preventDefault(); // no focus change or text selection under ⌘
    // ponytail: own double-click check; WebKit may not fire dblclick once pointerdown is prevented.
    if (event.timeStamp - lastTap.current < 350) {
      lastTap.current = -Infinity;
      setOffset({ x: 0, y: 0 }); localStorage.removeItem(KEY);
      return;
    }
    const target = event.currentTarget;
    const home = homeOf(target, offset), start = toPx(offset), pointer = { x: event.clientX, y: event.clientY };
    let latest = offset, moved = false;
    target.setPointerCapture(event.pointerId);
    setGuides({ home, ...snapToGuides(start, home, viewport()) });
    const move = (next: PointerEvent) => {
      moved = true;
      const snapped = snapToGuides({ x: start.x + next.clientX - pointer.x, y: start.y + next.clientY - pointer.y }, home, viewport());
      latest = toFraction(snapped);
      setOffset(latest); setGuides({ home, ...snapped });
    };
    const end = (up: PointerEvent) => {
      target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", end); target.removeEventListener("pointercancel", end);
      setGuides(null);
      lastTap.current = moved ? -Infinity : up.timeStamp;
      if (moved) localStorage.setItem(KEY, JSON.stringify(latest));
    };
    target.addEventListener("pointermove", move); target.addEventListener("pointerup", end); target.addEventListener("pointercancel", end);
  }

  const edges = guides && [innerWidth / 2 - guides.home.width / 2, innerWidth / 2 + guides.home.width / 2 - 1];
  return <>
    {guides && edges && <>
      {edges.map(left => <div key={left} className={cn("snap-guide vertical", guides.vertical && "active")} aria-hidden="true" style={{ left }} />)}
      <div className={cn("snap-guide horizontal", guides.horizontal && "active")} aria-hidden="true" style={{ top: guides.home.top }} />
    </>}
    <div {...props} ref={node} className={cn(className, guides && "cursor-grabbing select-none")} onPointerDown={onPointerDown}
      style={phone ? style : { ...style, position: "relative", left: `${offset.x * 100}vw`, top: `${offset.y * 100}vh` }}>
      {children}
    </div>
  </>;
}
