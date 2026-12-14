// Progress events in the database, scoped to the caller's userId (see progress.ts).
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@todalo/db";
import { progressEvents, userSettings } from "@todalo/db/schema";
import type { ProgressEvent } from "./progress";

/**
 * Records a completed task occurrence: a milestone when it is one of a goal's
 * milestones, a plain task otherwise. One round trip; a repeat is a no-op.
 * Never throws: progress must not fail the completion that earned it.
 */
export async function recordTaskProgress(userId: string, task: { id: string; dueDate: Date | null; recurrence: unknown }) {
  const ref = task.recurrence && task.dueDate ? `${task.id}@${task.dueDate.toISOString()}` : task.id;
  try {
    await db.execute(sql`
      insert into progress_events (id, user_id, kind, ref)
      values (${crypto.randomUUID()}, ${userId},
        case when exists (select 1 from goal_tasks where task_id = ${task.id} and user_id = ${userId} and milestone_criteria is not null)
          then 'milestone'::progress_event_kind else 'task'::progress_event_kind end,
        ${ref})
      on conflict do nothing`);
  } catch (error) { console.error("progress: task event not recorded", error); }
}

/** A reopened task (Undo, unchecking it) takes back what its completion earned. Never throws. */
export async function forgetTaskProgress(userId: string, taskId: string) {
  try {
    await db.delete(progressEvents).where(and(eq(progressEvents.userId, userId), eq(progressEvents.ref, taskId), inArray(progressEvents.kind, ["task", "milestone"])));
  } catch (error) { console.error("progress: task event not removed", error); }
}

/** Records a completed ritual run (one per run). Never throws. */
export async function recordRitualProgress(userId: string, runId: string, kind: string) {
  try {
    await db.insert(progressEvents).values({ userId, kind: "ritual", ref: runId, detail: kind }).onConflictDoNothing();
  } catch (error) { console.error("progress: ritual event not recorded", error); }
}

export async function listProgressEvents(userId: string): Promise<ProgressEvent[]> {
  return db.select({ kind: progressEvents.kind, detail: progressEvents.detail, at: progressEvents.at })
    .from(progressEvents).where(eq(progressEvents.userId, userId));
}

/**
 * The highest level whose level-up showed on any device. The first read stores the level
 * then (`current`) and returns it, so an account never gets a backlog celebration.
 */
export async function levelSeen(userId: string, current: number): Promise<number> {
  const [row] = await db.select({ levelSeen: userSettings.levelSeen }).from(userSettings).where(eq(userSettings.userId, userId));
  if (row?.levelSeen != null) return row.levelSeen;
  await markLevelSeen(userId, current);
  return current;
}

/** A device showed `level`'s level-up. Keeps the greater of the stored and new level, so it never goes down. */
export async function markLevelSeen(userId: string, level: number) {
  await db.insert(userSettings).values({ userId, levelSeen: level }).onConflictDoUpdate({
    target: userSettings.userId,
    set: { levelSeen: level },
    // GREATEST(old, new) as a conflict guard: one atomic statement, so devices racing can't lower it.
    setWhere: or(isNull(userSettings.levelSeen), lt(userSettings.levelSeen, level)),
  });
}
