// Goals ticket 26: the user's Energy ratings in the database, scoped to the caller's userId.
import { and, eq, gte } from "drizzle-orm";
import { db } from "@todalo/db";
import { calendarEvents, energyRatings, projects, tasks } from "@todalo/db/schema";
import { ENERGY_COACH_DAYS, type EnergyFact, type EnergyRatingDto, type EnergySubject, type EnergyValue } from "./energy";

/** The task's occurrence fields; null when the user has no such task. */
export async function energyTask(userId: string, id: string) {
  const [row] = await db.select({ dueDate: tasks.dueDate, completedAt: tasks.completedAt, status: tasks.status })
    .from(tasks).where(and(eq(tasks.userId, userId), eq(tasks.id, id)));
  return row ?? null;
}

/** The event's start; null when the user has no such event. */
export async function energyEvent(userId: string, id: string) {
  const [row] = await db.select({ start: calendarEvents.start }).from(calendarEvents).where(and(eq(calendarEvents.userId, userId), eq(calendarEvents.id, id)));
  return row ?? null;
}

/** Rates one occurrence (a second rating replaces the first); null clears it. */
export async function saveEnergy(userId: string, subject: EnergySubject, rating: EnergyValue | null, at: Date) {
  const own = "taskId" in subject ? eq(energyRatings.taskId, subject.taskId) : eq(energyRatings.eventId, subject.eventId);
  if (!rating) {
    await db.delete(energyRatings).where(and(eq(energyRatings.userId, userId), own, eq(energyRatings.occurrence, subject.occurrence)));
    return;
  }
  await db.insert(energyRatings).values({ userId, ...subject, rating, ratedAt: at })
    .onConflictDoUpdate({ target: ["taskId" in subject ? energyRatings.taskId : energyRatings.eventId, energyRatings.occurrence], set: { rating, ratedAt: at } });
}

export async function listEnergy(userId: string, since: Date): Promise<EnergyRatingDto[]> {
  const rows = await db.select({ taskId: energyRatings.taskId, eventId: energyRatings.eventId, occurrence: energyRatings.occurrence, rating: energyRatings.rating })
    .from(energyRatings).where(and(eq(energyRatings.userId, userId), gte(energyRatings.occurrence, since)));
  return rows.map(row => ({ ...row, occurrence: row.occurrence.toISOString() }));
}

/** The ratings the Coach reads: from the last ENERGY_COACH_DAYS. */
export const coachEnergy = (userId: string) => energyFacts(userId, new Date(Date.now() - ENERGY_COACH_DAYS * 86_400_000));

/** Ratings since `since` with the titles and projects the Coach reads. */
export async function energyFacts(userId: string, since: Date): Promise<EnergyFact[]> {
  const rows = await db.select({
    occurrence: energyRatings.occurrence, rating: energyRatings.rating,
    taskTitle: tasks.title, project: projects.name, eventTitle: calendarEvents.title, allDay: calendarEvents.allDay,
  }).from(energyRatings)
    .leftJoin(tasks, eq(tasks.id, energyRatings.taskId))
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(calendarEvents, eq(calendarEvents.id, energyRatings.eventId))
    .where(and(eq(energyRatings.userId, userId), gte(energyRatings.occurrence, since)));
  return rows.map(row => ({
    title: row.taskTitle ?? row.eventTitle ?? "", kind: row.taskTitle !== null ? "task" as const : "event" as const,
    project: row.project, occurrence: row.occurrence, allDay: row.allDay ?? false, rating: row.rating,
  }));
}
