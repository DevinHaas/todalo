// Goals ticket 27: accountability notifications ("nudges"). Pure (no database).
//
// Four triggers, each toggleable in Settings › Rituals: a current-season goal
// dropped to Adjust or Off track since last week, a scheduled primary-goal
// task's time passed today without it being done, today's Check-in is
// missed, and nothing was completed by the work reminder's time (idleDay).
// At most DAILY_NUDGES a day, none in quiet hours. Besides those, a ritual
// whose time came is pushed (ritualReady): the user set that time, so it
// ignores the cap and quiet hours. The server wakes
// at nextNudgeAt (apps/api nudge-scheduler.ts) and sends by push and the live
// stream; old builds poll POST /nudges. What went out is recorded (nudge_log),
// so two devices never show the same one.
import { bandLabels, goalStatus, seasonSignals, type GoalBand, type StatusInputs } from "./goal-status";
import { localParts, plusDays, type DayContext } from "./drafts";
import { readyBodies, readyRituals, readyTitles, type NotifyKind, type NudgeSettingsDto, type RitualSettingsDto, type RunStatus, type WorkReminderDto } from "./ritual-dto";
import { seasonProgress } from "./season-days";
import { hasTimeIn, serves, type WeekLinks } from "./weekly-review";

export type { NudgeSettingsDto };
export type NudgeKind = "statusDrop" | "missedTask" | "missedCheckIn" | "idleDay" | "ritualReady";
/** One notification to show. `key` names the trigger instance: it is sent at most once. `ritual`: ritualReady's ritual. */
export interface NudgeDto { key: string; kind: NudgeKind; title: string; body: string; goalId: string | null; taskId: string | null; ritual?: NotifyKind }
export interface NudgesDto { nudges: NudgeDto[] }

export const DAILY_NUDGES = 2;
/** The Check-in counts as missed this long after its time. */
export const CHECK_IN_GRACE_MINUTES = 120;
/** A scheduled task without an end runs this long. */
const DEFAULT_MINUTES = 30;

/** Whether HH:MM falls in quiet hours; they may run past midnight, and equal times mean none. */
export function inQuietHours(time: string, { quietStart, quietEnd }: Pick<NudgeSettingsDto, "quietStart" | "quietEnd">) {
  if (quietStart === quietEnd) return false;
  return quietStart < quietEnd ? time >= quietStart && time < quietEnd : time >= quietStart || time < quietEnd;
}

const rank: Record<GoalBand, number> = { on_track: 2, too_early: 2, adjust: 1, off_track: 0 };

/**
 * Goals whose band is worse than at the end of last season week and now Adjust
 * or Off track. Once per goal, week and band.
 */
export function statusDrops({ season, today, now, zone, goals, inputs }: {
  season: { startDate: string; lengthDays: number }; today: string; now: Date; zone: string;
  goals: { goalId: string; title: string }[]; inputs: StatusInputs;
}): NudgeDto[] {
  const { day, perGoal } = seasonSignals({ ...season, today, now, zone, goalIds: goals.map(goal => goal.goalId), inputs });
  return goals.flatMap(goal => {
    const weeks = perGoal.get(goal.goalId) ?? [];
    const current = goalStatus({ day, length: season.lengthDays, weeks, reviewed: inputs.reviewed }).band;
    const before = goalStatus({ day: Math.max(0, day - 7), length: season.lengthDays, weeks: weeks.slice(0, -1), reviewed: inputs.reviewed }).band;
    if ((current !== "adjust" && current !== "off_track") || rank[current] >= rank[before]) return [];
    return [{
      key: `status:${goal.goalId}:w${weeks.length}:${current}`, kind: "statusDrop", goalId: goal.goalId, taskId: null,
      title: `${goal.title} is ${bandLabels[current]}`,
      body: `${before === "too_early" ? "That's its first status this season" : `It was ${bandLabels[before]} last week`}. Give it time on your schedule, or ask the Coach how to adjust.`,
    } satisfies NudgeDto];
  });
}

/** Today's scheduled tasks of a primary goal that are not done, with when they end. */
function primaryTasksToday(context: DayContext, today: string, zone: string) {
  const primary = context.goals.filter(goal => goal.tier === "primary" && !goal.archivedAt);
  if (!primary.length) return [];
  const fixed = new Set(context.fixedTaskIds);
  return context.tasks.flatMap(task => {
    const due = task.dueDate;
    if (task.status === "done" || !due || fixed.has(task.id) || !hasTimeIn(due, zone)) return [];
    const start = localParts(due, zone);
    if (start.day !== today) return [];
    const goal = primary.find(item => serves(task, item.goalId, context.links));
    if (!goal) return [];
    const end = task.dueDateEnd && task.dueDateEnd > due ? task.dueDateEnd : new Date(due.getTime() + DEFAULT_MINUTES * 60_000);
    return [{ task, due, start, end, goal }];
  });
}

/** Today's scheduled tasks of a primary goal whose end has passed and that are not done. */
export function missedTasks({ context, today, now, zone }: { context: DayContext; today: string; now: Date; zone: string }): NudgeDto[] {
  return primaryTasksToday(context, today, zone).filter(({ end }) => end <= now).map(({ task, due, start, goal }) => ({
    key: `task:${task.id}:${due.toISOString()}`, kind: "missedTask", goalId: goal.goalId, taskId: task.id,
    title: `Missed: ${task.title.slice(0, 80)}`,
    body: `Planned at ${start.time} for ${goal.title}. Move it to a new slot or mark it done.`,
  } satisfies NudgeDto));
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Today's Check-in, enabled and neither done nor skipped, CHECK_IN_GRACE_MINUTES after its time. */
export function missedCheckIn({ checkIn, status, today, time }: { checkIn: { enabled: boolean; time: string }; status: RunStatus | null; today: string; time: string }): NudgeDto[] {
  if (!checkIn.enabled || status !== null || minutes(time) < minutes(checkIn.time) + CHECK_IN_GRACE_MINUTES) return [];
  return [{ key: `checkin:${today}`, kind: "missedCheckIn", goalId: null, taskId: null, title: "You skipped today's Check-in", body: "Take two minutes to plan today around your goals." }];
}

/** The work reminder: on, its time reached today, and no task completed today. */
export function idleDay({ workReminder, completedToday, today, time }: { workReminder: WorkReminderDto; completedToday: boolean; today: string; time: string }): NudgeDto[] {
  if (!workReminder.enabled || completedToday || time < workReminder.time) return [];
  return [{ key: `idle:${today}`, kind: "idleDay", goalId: null, taskId: null, title: "Nothing ticked off yet today", body: "Pick one task and start it now. Small progress still counts." }];
}

/** The rituals whose time came today and that are not done or skipped (readyRituals), once per ritual and period. */
export function ritualsReady(state: Parameters<typeof readyRituals>[0], time: string, weekday: number): NudgeDto[] {
  return readyRituals(state, time, weekday).map(({ kind, period }) => ({
    key: `ready:${kind}:${period}`, kind: "ritualReady", ritual: kind, goalId: null, taskId: null, title: readyTitles[kind], body: readyBodies[kind],
  }));
}

/** 0 = Sunday, for a YYYY-MM-DD calendar day. */
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

const hhmm = (total: number) => `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;

/**
 * The instant a local day and HH:MM fall on in `zone`. A time a DST jump
 * skips lands as far past the jump as it was into it (02:30 → 03:30), like
 * Temporal's "compatible".
 */
export function localInstant(day: string, time: string, zone: string) {
  const wall = Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), +time.slice(0, 2), +time.slice(3, 5));
  const offset = (instant: number) => {
    const local = localParts(new Date(instant), zone);
    return Date.UTC(+local.day.slice(0, 4), +local.day.slice(5, 7) - 1, +local.day.slice(8, 10), +local.time.slice(0, 2), +local.time.slice(3, 5)) - instant;
  };
  return new Date(wall - offset(wall - offset(wall)));
}

/**
 * The earliest instant after `now` at which a trigger could fire for the
 * user, so the scheduler wakes only then; null when none can. Candidates: the
 * end of each of today's primary-goal tasks still ahead, the Check-in's grace
 * end (today's while open, else tomorrow's) and, for status drops and
 * tomorrow's tasks, the next local day start (it also resets the cap, and
 * season weeks begin on one), and the work reminder's next time. One in quiet
 * hours moves to their end. Besides those, each notifying ritual's next time
 * (quiet hours don't apply). `context` is today's tasks; null when not loaded.
 */
export function nextNudgeAt({ nudges, checkIn, checkInStatus, season, context, now, zone, rituals, workReminder }: {
  nudges: NudgeSettingsDto; checkIn: { enabled: boolean; time: string }; checkInStatus: RunStatus | null;
  season: { startDate: string; lengthDays: number } | null; context: DayContext | null; now: Date; zone: string;
  /** Null: no ritual is pushed (nowhere to push to). */
  rituals?: Pick<RitualSettingsDto, "notify" | NotifyKind> | null; workReminder?: WorkReminderDto;
}): Date | null {
  const { day: today } = localParts(now, zone);
  const phase = season ? seasonProgress(season.startDate, season.lengthDays, today).phase : null;
  const candidates: Date[] = [];
  if (nudges.missedTask && phase === "running" && context) {
    candidates.push(...primaryTasksToday(context, today, zone).map(({ end }) => end).filter(end => end > now));
  }
  const grace = minutes(checkIn.time) + CHECK_IN_GRACE_MINUTES;
  // Past midnight the trigger never fires (missedCheckIn compares within a day).
  if (nudges.missedCheckIn && checkIn.enabled && grace < 24 * 60) {
    const due = localInstant(today, hhmm(grace), zone);
    candidates.push(checkInStatus === null && due > now ? due : localInstant(plusDays(today, 1), hhmm(grace), zone));
  }
  if ((nudges.statusDrop || nudges.missedTask) && phase && phase !== "over") candidates.push(localInstant(plusDays(today, 1), "00:00", zone));
  /** The first `time` after now, on a day `daysAhead` (from today) allows. */
  const nextAt = (time: string, daysAhead: (offset: number) => boolean) => {
    for (let offset = 0; offset <= 7; offset++) {
      const at = localInstant(plusDays(today, offset), time, zone);
      if (at > now && daysAhead(offset)) return at;
    }
    return null;
  };
  if (workReminder?.enabled) candidates.push(nextAt(workReminder.time, () => true)!);
  const ritualTimes: Date[] = [];
  if (rituals?.notify) {
    if (rituals.checkIn.enabled) ritualTimes.push(nextAt(rituals.checkIn.time, () => true)!);
    if (rituals.eveningReview.enabled) ritualTimes.push(nextAt(rituals.eveningReview.time, () => true)!);
    const { weeklyReview } = rituals;
    if (weeklyReview.enabled) ritualTimes.push(nextAt(weeklyReview.time, offset => weekdayOf(plusDays(today, offset)) === weeklyReview.day)!);
  }
  const outOfQuiet = (at: Date) => {
    const { day, time } = localParts(at, zone);
    return inQuietHours(time, nudges) ? localInstant(time < nudges.quietEnd ? day : plusDays(day, 1), nudges.quietEnd, zone) : at;
  };
  const times = [...candidates.map(at => outOfQuiet(at).getTime()), ...ritualTimes.map(at => at.getTime())];
  return times.length ? new Date(Math.min(...times)) : null;
}

/** The nudges to send now: not sent before, up to the day's cap (`sentToday` counts today's). */
export function pickNudges(candidates: readonly NudgeDto[], sent: ReadonlySet<string>, sentToday: number): NudgeDto[] {
  return candidates.filter(nudge => !sent.has(nudge.key)).slice(0, Math.max(0, DAILY_NUDGES - sentToday));
}

/**
 * The banner in Today and the week view: whether a task of one of `goalIds`
 * (the primary goals) has a time of day in [from, to). Done ones count: the
 * time was planned.
 */
export function primaryTimePlanned({ tasks, goalIds, links, from, to, zone }: {
  tasks: readonly { id: string; projectId: string | null; dueDate: Date | string | null }[];
  goalIds: readonly string[]; links: WeekLinks; from: Date; to: Date; zone: string;
}) {
  return tasks.some(task => {
    if (!task.dueDate) return false;
    const start = new Date(task.dueDate);
    return start >= from && start < to && hasTimeIn(start, zone) && goalIds.some(goalId => serves(task, goalId, links));
  });
}
