// The phone's bottom sheets (Settings, Profile, the task sheet): a finger on a handle pulls the
// sheet down; far or fast enough closes it, and `close` drops it (from wherever a swipe left it)
// while the dim fades, before `onClosed` unmounts it. Wider screens close at once.
import { useRef, type PointerEvent } from "react";

const phone = () => matchMedia("(max-width: 767px)").matches;

/** `handles`: a selector for where a drag may start (taps on buttons, links and fields inside stay clicks). */
export function useSheetDrag<T extends HTMLElement>(onClosed: () => void, handles: string) {
  const ref = useRef<T | null>(null);
  const drag = useRef<{ id: number; y: number; time: number; moved: boolean } | null>(null);
  const closing = useRef(false);
  const close = () => {
    const el = ref.current, backdrop = el?.parentElement;
    if (closing.current) return;
    if (!el || !backdrop || !phone() || matchMedia("(prefers-reduced-motion: reduce)").matches) return onClosed();
    closing.current = true;
    const ease = { duration: 280, easing: "cubic-bezier(.16, 1, .3, 1)" /* styles.css --ease-out-sheet */, fill: "forwards" as const };
    backdrop.animate([{ backgroundColor: getComputedStyle(backdrop).backgroundColor }, { backgroundColor: "transparent" }], ease);
    el.animate([{ transform: el.style.transform || "none" }, { transform: "translateY(100%)" }], ease).onfinish = onClosed;
  };
  const release = (event: PointerEvent<T>) => {
    const start = drag.current, el = ref.current;
    drag.current = null;
    if (!start?.moved || !el) return;
    const dy = event.clientY - start.y;
    if (dy > 120 || (dy > 30 && dy / (event.timeStamp - start.time) > .5)) return close();
    el.animate([{ transform: el.style.transform }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2, .8, .2, 1)" });
    el.style.transform = "";
  };
  // The pointer is captured only once it moves, so taps on the handle's buttons stay clicks.
  const handlers = {
    onPointerDown(event: PointerEvent<T>) {
      const target = event.target as Element;
      if (phone() && target.closest(handles) && !target.closest("button, a, input, textarea, [role=button]"))
        drag.current = { id: event.pointerId, y: event.clientY, time: event.timeStamp, moved: false };
    },
    onPointerMove(event: PointerEvent<T>) {
      const start = drag.current, el = ref.current;
      if (!start || !el || start.id !== event.pointerId) return;
      const dy = Math.max(0, event.clientY - start.y);
      if (!start.moved && dy < 6) return;
      if (!start.moved) { start.moved = true; event.currentTarget.setPointerCapture(event.pointerId); }
      el.style.transform = `translateY(${dy}px)`;
    },
    onPointerUp: release,
    onPointerCancel: release,
  };
  return { ref, close, handlers };
}
