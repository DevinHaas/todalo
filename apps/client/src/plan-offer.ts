// 2026-12 Plan mode: what the Coach can plan right now, published by the shown
// Plan sidebar (schedule-screens usePlanner) and offered by the Coach bar: a pill
// beside the closed Sprout ("Plan my day · 9 tasks · 4h free") and a chip in the
// open bar. The plan itself is the ordinary day/week draft, decided in the bar.
// ponytail: one module store, like planRitual; one Plan sidebar is shown at a time.

export interface PlanOffer {
  scope: "day" | "week";
  /** Tasks waiting in the Plan sidebar, and the overdue ones among them. */
  count: number; overdue: number;
  /** Open minutes left today (day) or this week (week). */
  freeMinutes: number;
  /** The open draft of that day/week, if any (the bar decides it). */
  draftId: string | null;
  drafting: boolean;
  /** Why the Coach couldn't draft ("Nothing to plan…"), shown in the bar. */
  message: string | null;
  plan(): void;
}

let offer: PlanOffer | null = null;
const watchers = new Set<() => void>();
export const planOffer = {
  get: () => offer,
  set(next: PlanOffer | null) { offer = next; watchers.forEach(watcher => watcher()); },
  subscribe(watcher: () => void) { watchers.add(watcher); return () => { watchers.delete(watcher); }; },
};

/** "4h free", "45m free", "1h 30m free". */
export function freeLabel(minutes: number) {
  const hours = Math.floor(minutes / 60), rest = Math.round(minutes % 60);
  return `${hours ? `${hours}h` : ""}${hours && rest ? " " : ""}${rest || !hours ? `${rest}m` : ""} free`;
}
