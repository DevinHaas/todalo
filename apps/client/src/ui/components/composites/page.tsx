import type * as React from "react";
import { useLayoutEffect, useRef } from "react";

import { cn } from "../../lib/utils";

/**
 * App layout recipes (Todoist page anatomy), so screens never hand-roll them:
 * a page header, titled sections, list rows and sidebar sections.
 */

function PageHeader({ title, icon, actions, className, ...props }: Omit<React.ComponentProps<"div">, "title"> & {
  title: React.ReactNode; icon?: React.ReactNode; actions?: React.ReactNode;
}) {
  return (
    <div data-slot="page-header" className={cn("mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2", className)} {...props}>
      <h1 className="flex min-w-0 items-center gap-2.5 text-2xl font-bold [overflow-wrap:anywhere]">{icon}{title}</h1>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

function PageSection({ title, actions, className, children, ...props }: Omit<React.ComponentProps<"section">, "title"> & {
  title: React.ReactNode; actions?: React.ReactNode;
}) {
  return (
    <section data-slot="page-section" className={cn("mt-7", className)} {...props}>
      <div className="flex items-center justify-between gap-2 border-b border-border pb-1.5">
        <h2 className="text-sm font-bold">{title}</h2>{actions}
      </div>
      {children}
    </section>
  );
}

function List({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul data-slot="list" className={cn("flex flex-col", className)} {...props} />;
}

/** A Todoist list row: compact, a hairline divider, tools revealed on hover/focus (`group-hover`). */
function ListRow({ className, ...props }: React.ComponentProps<"li">) {
  return <li data-slot="list-row" className={cn("group/row flex min-h-row items-center gap-2 border-b border-border-subtle py-1.5", className)} {...props} />;
}

/** Secondary text: hints, states, counts. */
function Hint({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="hint" className={cn("text-xs-plus text-muted-foreground", className)} {...props} />;
}

function SidebarSectionHeader({ title, action, className, ...props }: Omit<React.ComponentProps<"div">, "title"> & { title: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div data-slot="sidebar-section-header" className={cn("flex h-control-sm items-center justify-between pr-0.5 pl-2 text-xs-plus font-semibold text-muted-foreground", className)} {...props}>
      <span>{title}</span>{action}
    </div>
  );
}

/** For a router link in the sidebar: active when it has aria-current="page" (NavLink) or data-active. */
const sidebarItemClassName = [
  "flex h-sidebar-item min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-sm text-sidebar-foreground no-underline outline-none",
  "hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring",
  "aria-[current=page]:bg-brand-tint aria-[current=page]:text-brand-tint-foreground data-active:bg-brand-tint data-active:text-brand-tint-foreground",
  "[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-subtle-foreground aria-[current=page]:[&_svg]:text-brand-tint-foreground",
].join(" ");

/**
 * The right sidebar beside a screen (the unscheduled tasks next to the schedule;
 * later rituals and the Coach chat): a titled column the window's full height, beside the page column.
 * On the phone it is a bottom sheet instead: it rises over the dimmed page, and a tap on the
 * page or a swipe down on its handle/header closes it (onClose).
 */
function RightSidebar({ title, actions, onClose, className, children, ...props }: Omit<React.ComponentProps<"aside">, "title"> & {
  title: React.ReactNode; actions?: React.ReactNode; onClose?: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; y: number; time: number; moved: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    slide(el, "in");
    // Callers unmount the panel to close it, so a detached copy plays the slide out
    // in its place. ponytail: the copy is a static snapshot (no handlers), fine for .25s.
    return () => {
      if (!el.isConnected) return;
      const ghost = el.cloneNode(true) as HTMLElement;
      ghost.inert = true;
      ghost.setAttribute("aria-hidden", "true");
      ghost.style.pointerEvents = "none";
      el.after(ghost);
      ghost.scrollTop = el.scrollTop;
      const animation = slide(ghost, "out");
      if (animation) animation.onfinish = animation.oncancel = () => ghost.remove();
      else ghost.remove();
    };
  }, []);
  // The sheet follows a finger pulling its handle/header down; far or fast enough closes it.
  // The pointer is captured only once it moves, so a tap on a header button stays a click.
  const grab = (event: React.PointerEvent<HTMLDivElement>) => {
    if (onClose && ref.current && getComputedStyle(ref.current).position === "fixed") drag.current = { id: event.pointerId, y: event.clientY, time: event.timeStamp, moved: false };
  };
  const pull = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current, el = ref.current;
    if (!start || !el || start.id !== event.pointerId) return;
    const dy = Math.max(0, event.clientY - start.y);
    if (!start.moved && dy < 6) return;
    if (!start.moved) { start.moved = true; event.currentTarget.setPointerCapture(event.pointerId); }
    el.style.transform = `translateY(${dy}px)`;
  };
  const release = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current, el = ref.current;
    drag.current = null;
    if (!start?.moved || !el) return;
    const dy = event.clientY - start.y;
    if (dy > 120 || (dy > 30 && dy / (event.timeStamp - start.time) > .5)) return onClose?.();
    el.animate([{ transform: el.style.transform }, { transform: "none" }], { duration: 200, easing: EASE });
    el.style.transform = "";
  };
  return <>
    {onClose && <div aria-hidden="true" className="fixed inset-0 z-30 hidden max-md:block" onClick={onClose} />}
    <aside ref={ref} data-slot="right-sidebar" className={cn(
      "sticky top-0 flex h-svh w-sidebar shrink-0 flex-col gap-2 self-start overflow-y-auto border-l border-border pt-[max(.5rem,env(safe-area-inset-top))] pr-[max(.75rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-4",
      // The phone: a sheet from the bottom, clear of the status bar, above the keyboard; its shadow dims the page.
      "max-md:fixed max-md:inset-x-0 max-md:top-[calc(env(safe-area-inset-top)+.75rem)] max-md:bottom-[var(--keyboard-inset,0px)] max-md:z-30 max-md:h-auto max-md:self-auto max-md:rounded-t-[calc(1rem*var(--design-corners,1))] max-md:border-l-0 max-md:bg-background max-md:pt-0 max-md:shadow-[0_0_0_100vmax_rgb(0_0_0/.3)]",
      // Narrow windows (iPad portrait, a small Mac window): it floats over the page's right edge instead of squeezing it.
      "md:max-lg:fixed md:max-lg:top-0 md:max-lg:right-0 md:max-lg:z-30 md:max-lg:bg-background md:max-lg:shadow-[-12px_0_32px_-16px_rgb(0_0_0/.35)]",
      className)} {...props}>
      <div className="flex flex-col max-md:sticky max-md:top-0 max-md:z-10 max-md:-mx-4 max-md:touch-none max-md:bg-background max-md:px-4" onPointerDown={grab} onPointerMove={pull} onPointerUp={release} onPointerCancel={release}>
        {/* The phone's grab handle. */}
        <div aria-hidden="true" className="hidden justify-center pt-2 pb-1 max-md:flex"><span className="h-1.5 w-9 rounded-full bg-muted-foreground/30" /></div>
        {/* The Mac window drags by this header, as by the toolbar (Tauri ignores the buttons in it). */}
        <div className="flex h-control items-center justify-between gap-2" data-tauri-drag-region="">
          <h2 className="min-w-0 truncate text-sm font-bold" data-tauri-drag-region="">{title}</h2>{actions && <div className="flex items-center gap-1">{actions}</div>}
        </div>
      </div>
      {children}
    </aside>
  </>;
}

const EASE = "cubic-bezier(.2, .8, .2, 1)";
const DIM = (alpha: number) => `0 0 0 100vmax rgb(0 0 0 / ${alpha})`;

/**
 * Slides a right sidebar in or out. Beside the page (desktop) a negative right margin
 * lets the page column widen/narrow with it at a fixed panel width; floating over a narrow
 * window it slides across; as the phone's bottom sheet it rises or drops (from where a swipe
 * left it), the dim fading with it.
 */
function slide(el: HTMLElement, direction: "in" | "out") {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const floating = getComputedStyle(el).position === "fixed";
  const sheet = floating && window.matchMedia("(max-width: 767px)").matches;
  const hidden = sheet ? { transform: "translateY(100%)", boxShadow: DIM(0) } : floating ? { transform: "translateX(100%)" } : { marginRight: `${-el.offsetWidth}px` };
  const shown = sheet ? { transform: el.style.transform || "none", boxShadow: DIM(.3) } : floating ? { transform: "none" } : { marginRight: "0px" };
  return el.animate(direction === "in" ? [hidden, shown] : [shown, hidden],
    { duration: sheet ? 350 : 250, easing: sheet ? "cubic-bezier(.16, 1, .3, 1)" /* styles.css --ease-out-sheet */ : EASE, fill: direction === "out" ? "forwards" : "none" });
}

export { Hint, List, ListRow, PageHeader, PageSection, RightSidebar, SidebarSectionHeader, sidebarItemClassName };
