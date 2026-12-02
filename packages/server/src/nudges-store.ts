// Goals ticket 27: the accountability notifications sent, scoped to the caller's userId.
import { and, count, eq, gte, inArray, lte, min, ne, notInArray } from "drizzle-orm";
import { db } from "@todalo/db";
import { nudgeLog, nudgeSchedule, tasks } from "@todalo/db/schema";
import type { NudgeDto } from "./nudges";

/** How many went out on `day` (ritualReady doesn't count toward the cap), and which of `keys` were ever sent. */
export async function sentNudges(userId: string, day: string, keys: string[]) {
  const [[today], sent] = await Promise.all([
    db.select({ n: count() }).from(nudgeLog).where(and(eq(nudgeLog.userId, userId), eq(nudgeLog.day, day), ne(nudgeLog.kind, "ritualReady"))),
    keys.length ? db.select({ key: nudgeLog.key }).from(nudgeLog).where(and(eq(nudgeLog.userId, userId), inArray(nudgeLog.key, keys))) : [],
  ]);
  return { today: today?.n ?? 0, sent: new Set(sent.map(row => row.key)) };
}

/** Records the nudges; returns the keys this call recorded (another device may have just sent one). */
export async function claimNudges(userId: string, day: string, nudges: NudgeDto[]) {
  if (!nudges.length) return [];
  const rows = await db.insert(nudgeLog).values(nudges.map(nudge => ({ userId, key: nudge.key, kind: nudge.kind, day })))
    .onConflictDoNothing({ target: [nudgeLog.userId, nudgeLog.key] }).returning({ key: nudgeLog.key });
  return rows.map(row => row.key);
}

/** Whether the user completed a task at or after `since`, besides `exclude` (the ritual items), for the work reminder. */
export async function completedSince(userId: string, since: Date, exclude: string[]) {
  const [row] = await db.select({ id: tasks.id }).from(tasks)
    .where(and(eq(tasks.userId, userId), gte(tasks.completedAt, since), exclude.length ? notInArray(tasks.id, exclude) : undefined)).limit(1);
  return Boolean(row);
}

// The scheduler's table (apps/api nudge-scheduler.ts): when to look at each user next.

/** The earliest next_at over all users. */
export async function earliestNudge() {
  const [row] = await db.select({ at: min(nudgeSchedule.nextAt) }).from(nudgeSchedule);
  return row?.at ?? null;
}

export const dueNudges = (at: Date) =>
  db.select({ userId: nudgeSchedule.userId, timeZone: nudgeSchedule.timeZone }).from(nudgeSchedule).where(lte(nudgeSchedule.nextAt, at));

export async function nudgeEntry(userId: string) {
  const [row] = await db.select({ timeZone: nudgeSchedule.timeZone, nextAt: nudgeSchedule.nextAt }).from(nudgeSchedule).where(eq(nudgeSchedule.userId, userId));
  return row ?? null;
}

export async function setNudgeZone(userId: string, timeZone: string) {
  await db.insert(nudgeSchedule).values({ userId, timeZone }).onConflictDoUpdate({ target: nudgeSchedule.userId, set: { timeZone, updatedAt: new Date() } });
}

export async function setNextNudge(userId: string, nextAt: Date | null) {
  await db.update(nudgeSchedule).set({ nextAt }).where(eq(nudgeSchedule.userId, userId));
}
