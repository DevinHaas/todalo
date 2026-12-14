// Progress (gamification): XP and levels, the gentle daily streak and badges, all
// derived on read from the user's progress events (progress-store.ts). Pure, so the
// client imports the catalog and types from here too.
//
// An event is one finished thing: a completed task occurrence, a completed goal
// milestone or a completed ritual. Days and hours are the user's own, so the reader
// passes their time zone; nothing about days is stored.

export type ProgressKind = "task" | "milestone" | "ritual";
export type RitualDetail = "check_in" | "evening_review" | "weekly_review" | "season_review";
export interface ProgressEvent { kind: ProgressKind; detail: string | null; at: Date }

export const RARITIES = ["common", "uncommon", "rare", "epic", "legendary"] as const;
export type Rarity = (typeof RARITIES)[number];

// ---------- XP and levels ----------

/** XP per event. Read-time, so retuning changes everyone's XP at once (on purpose). */
export function xpFor(event: Pick<ProgressEvent, "kind" | "detail">): number {
  if (event.kind === "task") return 10;
  if (event.kind === "milestone") return 40;
  switch (event.detail) {
    case "weekly_review": return 30;
    case "season_review": return 60;
    default: return 15; // Check-in, Evening review
  }
}

/** XP needed to reach `level` (1 is the start): 0, 60, 180, 360, 600… */
export const levelFloor = (level: number) => 30 * level * (level - 1);

/** The tree grows with you: each tier is a stretch of levels. */
export const LEVEL_TIERS = [
  { from: 1, name: "Seed" },
  { from: 3, name: "Shoot" },
  { from: 6, name: "Seedling" },
  { from: 10, name: "Sapling" },
  { from: 15, name: "Young tree" },
  { from: 20, name: "Shaped tree" },
  { from: 30, name: "Bonsai" },
  { from: 45, name: "Mossy bonsai" },
  // The top is meant to take years: about 2 for a daily heavy user, 4+ for a steady one.
  { from: 60, name: "Elder bonsai" },
] as const;

export interface LevelDto { level: number; name: string; xp: number; floor: number; next: number }

export function levelFor(xp: number): LevelDto {
  // floor(n) = 30n(n-1) ≤ xp  →  n = ⌊(1 + √(1 + 4xp/30)) / 2⌋
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * xp) / 30)) / 2));
  if (levelFloor(level + 1) <= xp) level++; // float edge
  if (levelFloor(level) > xp) level--;
  const name = [...LEVEL_TIERS].reverse().find(tier => level >= tier.from)!.name;
  return { level, name, xp, floor: levelFloor(level), next: levelFloor(level + 1) };
}

// ---------- Days ----------

export function dayIn(zone: string, at: Date): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(at).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function hourIn(zone: string, at: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(at));
}

/** `YYYY-MM-DD` arithmetic in UTC, so no zone or DST shifts a calendar day. */
export function shiftDay(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Monday of the day's week (weeks start on Monday). */
export function weekOf(day: string): string {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDay(day, -weekday);
}

// ---------- Badges ----------

export interface ProgressStats {
  tasks: number;
  milestones: number;
  rituals: Record<RitualDetail, number>;
  bestDay: number;
  earlyTasks: number;
  lateTasks: number;
  longestStreak: number;
  activeDays: number;
  perfectWeeks: number;
  comebacks: number;
  level: number;
}

export type BadgeIcon =
  "footprints" | "list-checks" | "layers" | "mountain" | "trophy" | "tree-pine" | "flame" | "calendar-check" | "moon" | "gem" | "infinity" | "sparkles" | "repeat" | "zap" | "rocket" | "sunrise" | "moon-star" | "sun" | "sunset" | "notebook-pen" | "compass" | "telescope" | "wheat" | "flag" | "mountain-snow" | "tree-deciduous" | "crown" | "list-todo" | "trees" | "calendar-days" | "calendar-range";

export interface BadgeDefinition {
  id: string;
  name: string;
  /** How to earn it, in one short line. */
  description: string;
  rarity: Rarity;
  icon: BadgeIcon;
  /** Earned when value(stats) reaches target. */
  target: number;
  value: (stats: ProgressStats) => number;
}

const tasks = (s: ProgressStats) => s.tasks + s.milestones;
const streak = (s: ProgressStats) => s.longestStreak;

/** The badge case, in display order. Names are todalo's own. */
export const BADGES: readonly BadgeDefinition[] = [
  // Getting things done
  { id: "first-step", name: "First step", description: "Complete your first task", rarity: "common", icon: "footprints", target: 1, value: tasks },
  { id: "ten-down", name: "Ten down", description: "Complete 10 tasks", rarity: "common", icon: "list-checks", target: 10, value: tasks },
  { id: "warming-up", name: "Warming up", description: "Complete 50 tasks", rarity: "common", icon: "list-todo", target: 50, value: tasks },
  { id: "steady-hands", name: "Steady hands", description: "Complete 100 tasks", rarity: "uncommon", icon: "layers", target: 100, value: tasks },
  { id: "deep-roots", name: "Deep roots", description: "Complete 500 tasks", rarity: "rare", icon: "mountain", target: 500, value: tasks },
  { id: "thousand-leaves", name: "A thousand leaves", description: "Complete 1,000 tasks", rarity: "epic", icon: "trophy", target: 1000, value: tasks },
  { id: "evergreen", name: "Evergreen", description: "Complete 10,000 tasks", rarity: "legendary", icon: "tree-pine", target: 10000, value: tasks },
  // Showing up
  { id: "spark", name: "Spark", description: "Keep a 3-day streak", rarity: "common", icon: "flame", target: 3, value: streak },
  { id: "full-week", name: "Full week", description: "Keep a 7-day streak", rarity: "uncommon", icon: "calendar-check", target: 7, value: streak },
  { id: "moon-cycle", name: "Moon cycle", description: "Keep a 30-day streak", rarity: "rare", icon: "moon", target: 30, value: streak },
  { id: "hundred-days", name: "Hundred days", description: "Keep a 100-day streak", rarity: "epic", icon: "gem", target: 100, value: streak },
  { id: "full-circle", name: "Full circle", description: "Keep a 365-day streak", rarity: "epic", icon: "infinity", target: 365, value: streak },
  { id: "old-growth", name: "Old growth", description: "Keep a 2-year streak", rarity: "legendary", icon: "trees", target: 730, value: streak },
  // Counted, not consecutive: steady part-time use still grows here.
  { id: "familiar-face", name: "Familiar face", description: "Be active on 100 days", rarity: "uncommon", icon: "calendar-days", target: 100, value: s => s.activeDays },
  { id: "seasoned", name: "Seasoned", description: "Be active on 365 days", rarity: "rare", icon: "calendar-range", target: 365, value: s => s.activeDays },
  { id: "unbroken", name: "Unbroken", description: "Be active all 7 days of a week", rarity: "rare", icon: "sparkles", target: 1, value: s => s.perfectWeeks },
  { id: "welcome-back", name: "Welcome back", description: "Return after a week away", rarity: "uncommon", icon: "repeat", target: 1, value: s => s.comebacks },
  // Big days and odd hours
  { id: "busy-bee", name: "Busy bee", description: "Complete 10 tasks in one day", rarity: "uncommon", icon: "zap", target: 10, value: s => s.bestDay },
  { id: "on-a-roll", name: "On a roll", description: "Complete 20 tasks in one day", rarity: "rare", icon: "rocket", target: 20, value: s => s.bestDay },
  { id: "early-bird", name: "Early bird", description: "Complete a task before 7 am", rarity: "uncommon", icon: "sunrise", target: 1, value: s => s.earlyTasks },
  { id: "night-owl", name: "Night owl", description: "Complete a task after 11 pm", rarity: "uncommon", icon: "moon-star", target: 1, value: s => s.lateTasks },
  // Rituals
  { id: "first-light", name: "First light", description: "Finish a Check-in", rarity: "common", icon: "sun", target: 1, value: s => s.rituals.check_in },
  { id: "wind-down", name: "Wind down", description: "Finish an Evening review", rarity: "common", icon: "sunset", target: 1, value: s => s.rituals.evening_review },
  { id: "quiet-evenings", name: "Quiet evenings", description: "Finish 30 Evening reviews", rarity: "rare", icon: "notebook-pen", target: 30, value: s => s.rituals.evening_review },
  { id: "look-back", name: "Look back", description: "Finish a Weekly review", rarity: "uncommon", icon: "compass", target: 1, value: s => s.rituals.weekly_review },
  { id: "a-season-of-weeks", name: "A season of weeks", description: "Finish 12 Weekly reviews", rarity: "epic", icon: "telescope", target: 12, value: s => s.rituals.weekly_review },
  { id: "harvest", name: "Harvest", description: "Finish a Season review", rarity: "rare", icon: "wheat", target: 1, value: s => s.rituals.season_review },
  // Goals
  { id: "waypoint", name: "Waypoint", description: "Complete a goal milestone", rarity: "uncommon", icon: "flag", target: 1, value: s => s.milestones },
  { id: "summit", name: "Summit", description: "Complete 10 goal milestones", rarity: "epic", icon: "mountain-snow", target: 10, value: s => s.milestones },
  // Growing
  { id: "shaped", name: "Shaped", description: "Reach level 20", rarity: "rare", icon: "tree-deciduous", target: 20, value: s => s.level },
  { id: "elder", name: "Elder", description: "Reach level 60", rarity: "legendary", icon: "crown", target: 60, value: s => s.level },
];

// ---------- The DTO ----------

export type DayState = "done" | "rest" | "missed" | "open" | "ahead";
export interface BadgeDto { id: string; earnedAt: string | null; value: number; target: number }
export interface ProgressDto {
  level: LevelDto;
  streak: {
    current: number;
    longest: number;
    /** Whether this week's one free rest day is still unused. */
    restLeft: boolean;
    /** Today has an event. */
    today: boolean;
    /** This week, Monday first. */
    week: { day: string; state: DayState }[];
  };
  totals: { tasks: number; milestones: number; rituals: number; activeDays: number };
  badges: BadgeDto[];
  /** The highest level whose level-up showed on any device (GET /progress adds it; absent from older servers). */
  levelSeen?: number;
}

/** Gaps of this many days or more before an active day count as a comeback. */
const COMEBACK_GAP = 7;
const EARLY_BEFORE = 7, LATE_FROM = 23;

/**
 * One pass over every day from the first event to today.
 *
 * Gentle streak: a day counts when it has any event. Each week (Mon–Sun) has one
 * rest day: the first missed day of a week during a streak keeps it alive (but
 * does not add to it); a second miss that week ends it. Today never breaks it.
 *
 * ponytail: O(days + events) on every read; fine for years of history. Cache per
 * user (or store derived totals) if reads ever get slow.
 */
export function deriveProgress(events: ProgressEvent[], zone: string, now = new Date()): ProgressDto {
  const today = dayIn(zone, now);
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  const byDay = new Map<string, ProgressEvent[]>();
  for (const event of sorted) {
    const day = dayIn(zone, event.at);
    const list = byDay.get(day);
    if (list) list.push(event); else byDay.set(day, [event]);
  }

  const stats: ProgressStats = {
    tasks: 0, milestones: 0, rituals: { check_in: 0, evening_review: 0, weekly_review: 0, season_review: 0 },
    bestDay: 0, earlyTasks: 0, lateTasks: 0, longestStreak: 0, activeDays: 0, perfectWeeks: 0, comebacks: 0, level: 1,
  };
  const earned = new Map<string, Date>();
  const award = (at: Date) => {
    for (const badge of BADGES) if (!earned.has(badge.id) && badge.value(stats) >= badge.target) earned.set(badge.id, at);
  };

  let xp = 0, run = 0, weekActive = 0, lastActive: string | null = null;
  const restUsed = new Set<string>();
  const states = new Map<string, DayState>();
  const first = sorted.length ? dayIn(zone, sorted[0].at) : today;

  for (let day = first; day <= today; day = shiftDay(day, 1)) {
    const week = weekOf(day);
    if (day === week) weekActive = 0;
    const list = byDay.get(day);
    if (list) {
      if (lastActive && shiftDay(lastActive, COMEBACK_GAP + 1) <= day) stats.comebacks++;
      lastActive = day;
      let doneToday = 0;
      for (const event of list) {
        xp += xpFor(event);
        if (event.kind === "ritual") {
          if (event.detail && event.detail in stats.rituals) stats.rituals[event.detail as RitualDetail]++;
        } else {
          if (event.kind === "task") stats.tasks++; else stats.milestones++;
          doneToday++;
          const hour = hourIn(zone, event.at);
          if (hour < EARLY_BEFORE && hour >= 4) stats.earlyTasks++;
          if (hour >= LATE_FROM || hour < 4) stats.lateTasks++;
        }
        stats.level = levelFor(xp).level;
        stats.bestDay = Math.max(stats.bestDay, doneToday);
        award(event.at);
      }
      stats.activeDays++;
      weekActive++;
      run++;
      states.set(day, "done");
      stats.longestStreak = Math.max(stats.longestStreak, run);
      if (weekActive === 7) stats.perfectWeeks++;
      award(list[list.length - 1].at);
    } else if (day === today) {
      states.set(day, "open");
    } else if (run > 0 && !restUsed.has(week)) {
      restUsed.add(week);
      states.set(day, "rest");
    } else {
      run = 0;
      states.set(day, "missed");
    }
  }

  const monday = weekOf(today);
  const week = Array.from({ length: 7 }, (_, at) => {
    const day = shiftDay(monday, at);
    return { day, state: day > today ? "ahead" as const : states.get(day) ?? "missed" as const };
  });
  return {
    level: levelFor(xp),
    streak: { current: run, longest: stats.longestStreak, restLeft: !restUsed.has(monday), today: byDay.has(today), week },
    totals: { tasks: stats.tasks, milestones: stats.milestones, rituals: Object.values(stats.rituals).reduce((a, b) => a + b, 0), activeDays: stats.activeDays },
    badges: BADGES.map(badge => ({
      id: badge.id,
      earnedAt: earned.get(badge.id)?.toISOString() ?? null,
      value: Math.min(badge.value(stats), badge.target),
      target: badge.target,
    })),
  };
}

export const badgeById = (id: string) => BADGES.find(badge => badge.id === id);
