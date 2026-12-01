import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

/** Sidebar width in rem (follows the text size). Per device: screens differ, so it stays in this browser. */
export const SIDEBAR_WIDTH = { min: 12, max: 28, initial: 16 } as const;
export const SIDEBAR_WIDTH_KEY = "todalo-sidebar-width";
type Store = Pick<Storage, "getItem" | "setItem">;

/** 12–28rem, never wider than 40% of the window (`viewport`, in rem); the minimum wins on tiny windows. */
export function clampSidebarWidth(width: number, viewport = Infinity) {
  return Math.round(Math.max(SIDEBAR_WIDTH.min, Math.min(width, SIDEBAR_WIDTH.max, viewport * .4)) * 16) / 16;
}

export function loadSidebarWidth(storage?: Pick<Store, "getItem">) {
  try {
    const saved = Number((storage ?? localStorage).getItem(SIDEBAR_WIDTH_KEY));
    return saved > 0 ? clampSidebarWidth(saved) : SIDEBAR_WIDTH.initial;
  } catch { return SIDEBAR_WIDTH.initial; }
}

export function saveSidebarWidth(width: number, storage?: Pick<Store, "setItem">) {
  try { (storage ?? localStorage).setItem(SIDEBAR_WIDTH_KEY, String(width)); } catch { /* not remembered */ }
}

/** Arrows step a whole rem (snapping, so the default stays reachable); Home/End jump to the minimum/maximum (APG window splitter). */
export function sidebarWidthForKey(key: string, width: number, viewport = Infinity) {
  switch (key) {
    case "ArrowLeft": return clampSidebarWidth(Math.ceil(width) - 1, viewport);
    case "ArrowRight": return clampSidebarWidth(Math.floor(width) + 1, viewport);
    case "Home": return clampSidebarWidth(SIDEBAR_WIDTH.min, viewport);
    case "End": return clampSidebarWidth(SIDEBAR_WIDTH.max, viewport);
    default: return null;
  }
}

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * The drag handle on the sidebar's right edge, a sibling of the aside in .app-shell (so it sits outside the
 * aside's data-tauri-drag-region and its scroll). It writes --sidebar-width on .app-shell itself, before
 * first paint, so a drag re-renders only this handle, not the whole shell.
 */
export function SidebarResizer() {
  const [width, setWidth] = useState(() => loadSidebarWidth());
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; from: number; to: number; rem: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  // ponytail: 40vw in CSS covers a window shrunk after the choice; aria-valuemax stays the static 28.
  useLayoutEffect(() => { ref.current?.parentElement?.style.setProperty("--sidebar-width", `min(${width}rem, 40vw)`); }, [width]);
  const commit = (next: number) => { setWidth(next); saveSidebarWidth(next); };
  const end = () => { if (drag.current) saveSidebarWidth(drag.current.to); drag.current = null; setDragging(false); };

  return <div ref={ref} className="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" tabIndex={0}
    aria-valuenow={width} aria-valuemin={SIDEBAR_WIDTH.min} aria-valuemax={SIDEBAR_WIDTH.max} data-dragging={dragging || undefined}
    // No text selection, and never a Tauri window drag, from a press on the handle.
    onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, from: width, to: width, rem: remPx() };
      setDragging(true);
    }}
    onPointerMove={(event) => {
      const d = drag.current;
      if (!d) return;
      d.to = clampSidebarWidth(d.from + (event.clientX - d.x) / d.rem, window.innerWidth / d.rem);
      setWidth(d.to);
    }}
    onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    onDoubleClick={() => commit(SIDEBAR_WIDTH.initial)}
    onKeyDown={(event: KeyboardEvent) => {
      const next = sidebarWidthForKey(event.key, width, window.innerWidth / remPx());
      if (next === null) return;
      event.preventDefault();
      commit(next);
    }} />;
}
