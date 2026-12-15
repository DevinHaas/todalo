// Client-safe JSON contract, input rules and day logic for rituals (goals
// ticket 11; zod only, no database imports, so the shared client may import these).
import { z } from "zod";
import type { WeekGoalSummary } from "./weekly-review";

export type { WeekGoalSummary };

export type RitualKind = "checkIn" | "eveningReview" | "weeklyReview" | "seasonReview";
export type RunStatus = "completed" | "skipped";
/** CONTEXT.md's progress rating scale, best first. */
export const progressRatings = ["massive", "solid", "mixed", "little", "not_relevant"] as const;
export type ProgressRating = (typeof progressRatings)[number];
export const ratingLabels: Record<ProgressRating, string> = {
  massive: "A massive amount", solid: "Solid", mixed: "Mixed", little: "Little progress", not_relevant: "Not relevant",
};

/** Which rituals the user does and when. Times are HH:MM on the user's own clock. */
export interface RitualSettingsDto {
  /** Morning: plan today (ticket 14b). */
  checkIn: { enabled: boolean; time: string };
  /** Ticket 14b: evening, rate today's progress on each season goal. */
  eveningReview: { enabled: boolean; time: string };
  /** day: 0 = Sunday … 6 = Saturday. */
  weeklyReview: { enabled: boolean; day: number; time: string };
  seasonReview: { enabled: boolean };
  /** Ticket 14b: "Notify me when a ritual is ready" (default on). */
  notify: boolean;
  /** Ticket 27: accountability notifications (nudges.ts). */
  nudges: NudgeSettingsDto;
}
/**
 * Ticket 27: which accountability notifications the user wants, and their quiet
 * hours (HH:MM on their clock; equal times mean none). All on by default.
 */
export interface NudgeSettingsDto { statusDrop: boolean; missedTask: boolean; missedCheckIn: boolean; quietStart: string; quietEnd: string }
/**
 * The daily work reminder (nudges.ts idleDay): at `time` if no task was completed today.
 * Beside `settings` in RitualsDto, never inside it: shipped Mac builds reject unknown
 * settings keys when they save (src-tauri rituals.rs, deny_unknown_fields).
 */
export interface WorkReminderDto { enabled: boolean; time: string }
export const defaultWorkReminder: WorkReminderDto = { enabled: true, time: "14:00" };
/**
 * GET /api/v1/rituals: the settings, today's Check-in (it plans today; its run is
 * recorded under `period`, yesterday, as ticket 11 did), today's Evening review
 * (`period` is today) and the Weekly review due now (the week starting `period`).
 */
export interface RitualsDto {
  settings: RitualSettingsDto;
  checkIn: { period: string; status: RunStatus | null; taskId: string | null };
  eveningReview: { period: string; status: RunStatus | null; taskId: string | null };
  weeklyReview: { period: string; status: RunStatus | null };
  /**
   * Ticket 14: the current season's review (its `period` is the season's start
   * date; null without a current season). `due` from the season's last day on:
   * the review is offered then, and on demand before.
   */
  seasonReview: { period: string | null; status: RunStatus | null; due: boolean };
  workReminder: WorkReminderDto;
}
export interface RatingDto { goalId: string; rating: ProgressRating; context: string | null }
/**
 * The answer to a ritual's planning question (ticket 12): "clear" is "No, I've
 * got a clear idea"; "help" asked for help planning (by hand on the schedule
 * for now; the Coach drafts a plan from it later). null when skipped or not asked.
 */
export type PlanningAnswer = "clear" | "help";
export interface RitualRunDto { id: string; kind: RitualKind; period: string; status: RunStatus; ratings: RatingDto[]; planning: PlanningAnswer | null; reflection?: Reflection | null }

/**
 * The Evening review's own answers (2026-11-30 redesign): mood on a 7-step
 * scale (0 = Rough … 6 = Glowing), what could have gone better, what to stop,
 * whether yesterday's "stop" was kept, and the day's energy ratings. Stored
 * with the run (ritual_runs.reflection); goal ratings stay in progress_ratings.
 */
export const moods = ["Rough", "Heavy", "A bit off", "Steady", "Good", "Great", "Glowing"] as const;
export const energyRatingValues = ["energizing", "draining"] as const;
export type EnergyRatingValue = (typeof energyRatingValues)[number];
const note = z.string().trim().min(1).max(200);
export const reflectionInput = z.object({
  mood: z.number().int().min(0).max(moods.length - 1).nullable(),
  better: z.array(note).max(10),
  stop: z.array(note).max(10),
  kept: z.boolean().nullable(),
  energy: z.array(z.object({
    kind: z.enum(["task", "event"]),
    id: z.string().min(1).max(200),
    title: z.string().trim().max(500),
    rating: z.enum(energyRatingValues),
  }).strict()).max(100).refine(items => new Set(items.map(item => `${item.kind}:${item.id}`)).size === items.length, { message: "Duplicate item" }),
}).strict();
export type Reflection = z.infer<typeof reflectionInput>;

/** One thing the user finished or attended today, for the Evening review's energy step. */
export interface DayItem { kind: "task" | "event"; id: string; title: string; start: string | null; end: string | null; projectId: string | null }

/** A task completed today (status done, completedAt within the day). */
export interface DoneTask { id: string; title: string; projectId: string | null; dueDate: Date | null; dueDateEnd: Date | null; completedAt: Date | null }
/** A timed calendar event today; `taskId` is the task Todalo pushed it for (its echo), else null. */
export interface DayEvent { id: string; title: string; start: Date; end: Date; taskId: string | null }

/**
 * The Evening review's energy list: only what was done today. Completed tasks
 * (selected by the caller), events that have ended by `now` and are not
 * Todalo's own echo of a task (the task stands for itself, as Today's echo
 * filter in calendar-connections.ts does; this also drops the Check-in and
 * Evening review items' echoes), and the Check-in once today's run was
 * completed. A task sits at its planned time when it had one today, else at
 * when it was ticked off.
 */
export function eveningDay({ done, events, checkIn, from, to, now }: {
  done: DoneTask[]; events: DayEvent[]; checkIn: { taskId: string; at: Date } | null; from: Date; to: Date; now: Date;
}): DayItem[] {
  return [
    ...done.map(task => ({ kind: "task" as const, id: task.id, title: task.title, projectId: task.projectId,
      start: (task.dueDate && task.dueDate >= from && task.dueDate < to ? task.dueDate : task.completedAt)!.toISOString(), end: task.dueDateEnd?.toISOString() ?? null })),
    ...events.filter(event => !event.taskId && event.end <= now)
      .map(event => ({ kind: "event" as const, id: event.id, title: event.title, projectId: null, start: event.start.toISOString(), end: event.end.toISOString() })),
    ...checkIn ? [{ kind: "task" as const, id: checkIn.taskId, title: "Check-in", projectId: null, start: checkIn.at.toISOString(), end: null }] : [],
  ].sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Energy ratings saved on a task's echo event (before echoes were dropped)
 * move to the task, so they are not orphaned; the task's own rating wins.
 */
export function rekeyEnergy(energy: Reflection["energy"], events: DayEvent[]): Reflection["energy"] {
  const taskOf = new Map(events.flatMap(event => event.taskId ? [[event.id, event.taskId] as const] : []));
  const moved = energy.map(item => {
    const taskId = item.kind === "event" ? taskOf.get(item.id) : undefined;
    return taskId ? { ...item, kind: "task" as const, id: taskId } : item;
  });
  const own = new Set(energy.filter(item => item.kind === "task").map(item => item.id));
  return moved.filter((item, index) => item === energy[index] || !own.has(item.id))
    .filter((item, index, all) => all.findIndex(other => other.kind === item.kind && other.id === item.id) === index);
}

/**
 * GET /api/v1/rituals/evening-review: today's run (if any), the current
 * season's goals summarised for today (goalGuess pre-fills the ratings),
 * today's finished tasks and past events, and the last earlier Evening
 * review's "stop" items (the next one asks whether they were kept).
 */
export interface EveningReviewDto {
  period: string; status: RunStatus | null; ratings: RatingDto[]; reflection: Reflection | null;
  goals: WeekGoalSummary[]; day: DayItem[]; lastStop: { period: string; items: string[] } | null;
}

/**
 * The Evening review's first guess at today's progress on one goal, from its
 * goal-linked tasks: finished work counts, planned-but-open work is "little",
 * nothing at all is "not relevant". The user always confirms or changes it.
 * ponytail: fixed thresholds; learn them per user if the guesses feel off.
 */
export function goalGuess({ completed, scheduledMinutes, keptMinutes }: Pick<WeekGoalSummary, "completed" | "scheduledMinutes" | "keptMinutes">): ProgressRating {
  if (completed >= 3 || keptMinutes >= 120) return "massive";
  if (completed === 2 || keptMinutes >= 60) return "solid";
  if (completed === 1) return "mixed";
  if (scheduledMinutes > 0) return "little";
  return "not_relevant";
}

/**
 * GET /api/v1/rituals/weekly-review (ticket 13): the week starting `period`
 * (Monday) per current-season goal, the week's own run if any, and `nextWeek`
 * (the Monday the planning step shows).
 */
export interface WeeklyReviewDto {
  period: string; nextWeek: string; status: RunStatus | null; ratings: RatingDto[]; planning: PlanningAnswer | null;
  goals: WeekGoalSummary[];
}

/** One earlier rating of a goal in the season: an Evening review's (or an old Check-in's) day or a Weekly review's Monday. */
export interface RatingHistoryItem { kind: "checkIn" | "eveningReview" | "weeklyReview"; period: string; rating: ProgressRating; context: string | null }
/**
 * GET /api/v1/rituals/season-review (ticket 14): the current season's review run
 * if any, and per season goal its completed ratings in the season, oldest first.
 * seasonId is null without a current season.
 */
export interface SeasonReviewDto {
  seasonId: string | null; period: string | null; status: RunStatus | null; ratings: RatingDto[];
  goals: { goalId: string; history: RatingHistoryItem[] }[];
}

export const defaultRitualSettings: RitualSettingsDto = {
  checkIn: { enabled: false, time: "09:00" }, eveningReview: { enabled: false, time: "20:00" }, weeklyReview: { enabled: false, day: 0, time: "17:00" }, seasonReview: { enabled: false }, notify: true,
  nudges: { statusDrop: true, missedTask: true, missedCheckIn: true, quietStart: "22:00", quietEnd: "07:00" },
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
});

export const ritualSettingsInput = z.object({
  checkIn: z.object({ enabled: z.boolean(), time }).strict(),
  eveningReview: z.object({ enabled: z.boolean(), time }).strict(),
  weeklyReview: z.object({ enabled: z.boolean(), day: z.number().int().min(0).max(6), time }).strict(),
  seasonReview: z.object({ enabled: z.boolean() }).strict(),
  notify: z.boolean(),
  // Optional: app builds from before ticket 27 send settings without it (the stored ones stay).
  nudges: z.object({ statusDrop: z.boolean(), missedTask: z.boolean(), missedCheckIn: z.boolean(), quietStart: time, quietEnd: time }).strict().optional(),
  // Optional: builds before the work reminder send settings without it (the stored one stays).
  workReminder: z.object({ enabled: z.boolean(), time }).strict().optional(),
}).strict();

/**
 * Finishing or skipping one ritual for one period. Recording the same kind and
 * period again replaces it (a replay or a redo), ratings and planning answer
 * included. A skip has neither.
 */
export const ritualRunInput = z.object({
  kind: z.enum(["checkIn", "eveningReview", "weeklyReview", "seasonReview"]),
  period: calendarDate,
  status: z.enum(["completed", "skipped"]),
  ratings: z.array(z.object({
    goalId: z.string().min(1).max(200),
    rating: z.enum(progressRatings),
    context: z.string().trim().max(5_000).nullable().optional().transform(value => value || null),
  }).strict()).max(100).refine(items => new Set(items.map(item => item.goalId)).size === items.length, { message: "Duplicate goal" }),
  planning: z.enum(["clear", "help"]).nullable().optional().transform(value => value ?? null),
  reflection: reflectionInput.nullable().optional().transform(value => value ?? null),
}).strict().refine(run => run.status === "completed" || (run.ratings.length === 0 && run.planning === null && run.reflection === null), { message: "A skipped ritual has no ratings, planning answer or reflection" })
  .refine(run => run.reflection === null || run.kind === "eveningReview", { message: "Only the Evening review has a reflection" })
  .refine(run => run.kind !== "weeklyReview" || mondayOf(run.period) === run.period, { message: "A Weekly review's period is the Monday starting its week" });

export type RitualSettingsInput = z.infer<typeof ritualSettingsInput>;
export type RitualRunInput = z.infer<typeof ritualRunInput>;

/** Calendar-day arithmetic on YYYY-MM-DD strings (no timezone involved). */
export function addDays(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The Monday starting the week that contains `day`. */
export function mondayOf(day: string) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

/**
 * The week a Weekly review held on `today` reviews: the Monday-to-Sunday week
 * most of which has passed (Thursday to Sunday review this week, Monday to
 * Wednesday the last one), so a Sunday and a Monday review both look back.
 */
export const weeklyReviewPeriod = (today: string) => mondayOf(addDays(today, -3));

/**
 * The period a Check-in held on `today` is recorded under: yesterday (ticket
 * 11 rated yesterday; kept so existing runs stay one per day). Since ticket
 * 14b it plans today and carries no ratings.
 */
export const checkInPeriod = (today: string) => addDays(today, -1);

/** Ticket 14b: the Evening review reflects on the day it is held. */
export const eveningReviewPeriod = (today: string) => today;

/** Ticket 14b: the rituals that notify when ready (the Season review is offered in the app only). */
export type NotifyKind = "checkIn" | "eveningReview" | "weeklyReview";
type RitualPeriod = { period: string; status: RunStatus | null };
/** The "ritual is ready" notification, in the app and pushed (nudges.ts ritualReady). */
export const readyTitles: Record<NotifyKind, string> = { checkIn: "Your Check-in is ready", eveningReview: "Your Evening review is ready", weeklyReview: "Your Weekly review is ready" };
export const readyBodies: Record<NotifyKind, string> = { checkIn: "Plan today: pick what to schedule.", eveningReview: "Three quiet minutes to close the day with Sprout.", weeklyReview: "Look back on the week and plan the next." };
/**
 * Ticket 14b: which rituals are ready at `time` (HH:MM) on `weekday` (0 =
 * Sunday) on the user's clock: on, their time reached today (the Weekly review
 * only on its day), and not done or skipped for their period. None while
 * notifications are off. The caller keeps it to one notification per period.
 */
export function readyRituals({ settings, checkIn, eveningReview, weeklyReview }: {
  settings: Pick<RitualSettingsDto, "notify" | NotifyKind>; checkIn: RitualPeriod; eveningReview: RitualPeriod; weeklyReview: RitualPeriod;
}, time: string, weekday: number) {
  if (!settings.notify) return [];
  const ready: { kind: NotifyKind; period: string }[] = [];
  if (settings.checkIn.enabled && time >= settings.checkIn.time && !checkIn.status) ready.push({ kind: "checkIn", period: checkIn.period });
  if (settings.eveningReview.enabled && time >= settings.eveningReview.time && !eveningReview.status) ready.push({ kind: "eveningReview", period: eveningReview.period });
  if (settings.weeklyReview.enabled && weekday === settings.weeklyReview.day && time >= settings.weeklyReview.time && !weeklyReview.status) ready.push({ kind: "weeklyReview", period: weeklyReview.period });
  return ready;
}

/**
 * The day a daily ritual's item (Check-in, Evening review) belongs on: today until today's Check-in is done
 * or skipped, then tomorrow. A missed day is never carried as overdue: the item
 * moves to today (rituals carry no penalty).
 */
export const checkInDay = (today: string, doneToday: boolean) => doneToday ? addDays(today, 1) : today;
