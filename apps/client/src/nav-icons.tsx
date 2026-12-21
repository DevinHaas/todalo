import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

// The sidebar's animated icons. Each is lucide's artwork split into stacked SVG layers inside one perspective
// box (.nav-icon, styles.css), so a layer can turn in real 3D; WebKit won't 3D-transform elements inside an SVG.
// The motion plays once when the mouse enters the row the icon sits in, and finishes even if the pointer leaves.

const layer = (className: string, children: ReactNode, style?: CSSProperties) =>
  <svg key={className + (style ? JSON.stringify(style) : "")} className={className} style={style} viewBox="0 0 24 24">{children}</svg>;
const index = (i: number) => ({ "--i": i }) as CSSProperties;

const days = ["M8 14h.01", "M12 14h.01", "M16 14h.01", "M8 18h.01", "M12 18h.01", "M16 18h.01"];
const arrow = (className?: string) => <><path className={className} d="M12 2v8" /><path className={className} d="m9 7 3 3 3-3" /></>;

const icons = {
  search: layer("ni-search", <><path d="m21 21-4.34-4.34" /><circle cx="11" cy="11" r="8" /></>),
  inbox: [
    layer("ni-tray", <><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></>),
    // The halo copy is drawn in the row's background colour: it cuts the tray's lid, so the tray reads as opening.
    layer("ni-arrow", <>{arrow("ni-halo")}{arrow()}</>),
  ],
  today: [
    layer("ni-cal", <><path d="M16 2v4" /><path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5" /><path d="M3 10h5" /><path d="M8 2v4" /></>),
    layer("ni-clock", <circle cx="16" cy="16" r="6" />),
    layer("ni-hands", <path d="M16 14v2.2l1.6 1" />),
  ],
  upcoming: layer("ni-days", <>
    <path d="M8 2v4" /><path d="M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" />
    {days.map((d, i) => <path key={d} className="ni-day" style={index(i)} d={d} />)}
  </>),
  // Bottom bar first: the bars stack upward.
  filters: ["M9 19h6", "M6 12h12", "M2 5h20"].map((d, i) => layer("ni-bar", <path d={d} />, index(i))),
  reporting: [
    layer("ni-axes", <path d="M3 3v16a2 2 0 0 0 2 2h16" />),
    layer("ni-line", <path pathLength={1} d="m19 9-5 5-4-4-3 3" />),
  ],
  help: layer("ni-help", <><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path className="ni-hop" d="M12 17h.01" /></>),
  settings: layer("ni-gear", <>
    <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
    <circle cx="12" cy="12" r="3" />
  </>),
};

export function NavIcon({ name }: { name: keyof typeof icons }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const icon = ref.current, row = icon?.closest("a, button");
    if (!icon || !row) return;
    // Only a pointer that rests on the row plays it: sweeping past the sidebar stays still.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const play = (event: Event) => {
      if ((event as PointerEvent).pointerType !== "mouse") return;
      clearTimeout(timer);
      timer = setTimeout(() => { icon.classList.remove("play"); void icon.offsetWidth; icon.classList.add("play"); }, 150); // reflow restarts the animations
    };
    const leave = () => clearTimeout(timer);
    row.addEventListener("pointerenter", play);
    row.addEventListener("pointerleave", leave);
    return () => { clearTimeout(timer); row.removeEventListener("pointerenter", play); row.removeEventListener("pointerleave", leave); };
  }, []);
  return <span ref={ref} className="nav-icon" aria-hidden="true">{icons[name]}</span>;
}
