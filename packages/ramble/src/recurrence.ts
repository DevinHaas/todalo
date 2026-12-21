import { addDays, addWeeks, addMonths, addYears, isAfter } from "date-fns";
import { z } from "zod";

export const recurrenceSchema = z.object({
  n: z.number().int().positive(),
  unit: z.enum(["day", "week", "month", "year"]),
  basedOn: z.enum(["scheduled", "completed"]),
  until: z.coerce.date().nullish(),
});

export type Recurrence = z.infer<typeof recurrenceSchema>;

export function getNextDueDate(current: Date, recurrence: Recurrence): Date {
  switch (recurrence.unit) {
    case "day":
      return addDays(current, recurrence.n);
    case "week":
      return addWeeks(current, recurrence.n);
    case "month":
      return addMonths(current, recurrence.n);
    case "year":
      return addYears(current, recurrence.n);
  }
}

const DAY = 86_400_000;

/** The clock in `timeZone` at `instant`, as if that clock were UTC. */
function wallClock(instant: number, timeZone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instant)).map(part => [part.type, Number(part.value)]));
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!) + instant % 1000;
}

/**
 * `getNextDueDate` on the calendar of `timeZone` instead of this process's: the clock time stays
 * across daylight saving, and month ends clamp by the user's day. A time the clocks skip moves
 * forward by the skipped hour, as local Dates do.
 */
export function nextDueDateIn(timeZone: string, current: Date, { n, unit }: Recurrence): Date {
  const wall = new Date(wallClock(current.getTime(), timeZone));
  if (unit === "day" || unit === "week") wall.setTime(wall.getTime() + n * (unit === "week" ? 7 : 1) * DAY);
  else {
    const day = wall.getUTCDate();
    wall.setUTCDate(1);
    wall.setUTCMonth(wall.getUTCMonth() + n * (unit === "year" ? 12 : 1));
    wall.setUTCDate(Math.min(day, new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth() + 1, 0)).getUTCDate()));
  }
  const target = wall.getTime();
  // The zone's offset a day earlier, then the one at that guess (they differ only around a change).
  const offset = (instant: number) => wallClock(instant, timeZone) - instant;
  const before = target - offset(target - DAY), after = target - offset(before);
  return new Date(wallClock(after, timeZone) === target ? after : before);
}

// The next-occurrence computation actually used at task completion:
// `basedOn: "completed"` advances from the completion timestamp rather than
// `dueDate`, and a passed `until` stops the recurrence (returns null) instead
// of generating another occurrence. `timeZone` is the completing device's;
// without it the dates are this process's local ones.
export function nextOccurrenceOnCompletion(
  dueDate: Date | null,
  completedAt: Date,
  recurrence: Recurrence,
  timeZone?: string,
): Date | null {
  const base = recurrence.basedOn === "completed" ? completedAt : (dueDate ?? completedAt);
  const next = timeZone ? nextDueDateIn(timeZone, base, recurrence) : getNextDueDate(base, recurrence);
  if (recurrence.until && isAfter(next, recurrence.until)) return null;
  return next;
}
