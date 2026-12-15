// Server-only sections, destinations and task hierarchy operations (moved from
// the legacy organization Server Actions, which now only add revalidatePath).
// Callers authenticate first and pass the session's userId; every query is
// owner-scoped, so a foreign ID behaves exactly like a missing one.
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@todalo/db";
import { sections, tasks } from "@todalo/db/schema";
import { assertTaskOrganization } from "@todalo/db/task-organization";
import { ownedTaskTree } from "@todalo/db/task-parent";
import { subtreeIds, taskTree } from "@todalo/db/task-parent-validation";
import { TaskOrganizationError } from "@todalo/db/task-organization-validation";
import { getProjectsForUser } from "./projects";
import { updateTask } from "./tasks";
import { atomically, inCollection } from "./bulk";
import { manualOrder } from "./today";
import { sectionInput, taskDestination, type TaskDestination } from "./organization-input";

/** One project's sections (null: the Inbox's), or every section without `projectId`. */
export async function getSectionsForUser(userId: string, projectId?: string | null) {
  const scope = projectId === undefined ? undefined : projectId === null ? isNull(sections.projectId) : eq(sections.projectId, projectId);
  return db.select().from(sections).where(and(eq(sections.userId, userId), scope)).orderBy(sections.sortOrder, sections.name);
}

/** Every place a task can be moved to (Inbox is `projectId: null`). */
export async function getOrganizationDestinations(userId: string) {
  const [projects, owned] = await Promise.all([getProjectsForUser(userId), getSectionsForUser(userId)]);
  // Archived projects (and their sections) are not destinations; the Inbox's sections (projectId null) are.
  const active = projects.filter(project => !project.archivedAt);
  const ids = new Set(active.map(project => project.id));
  return { projects: active.map(({ id, name }) => ({ id, name })), sections: owned.filter(section => section.projectId === null || ids.has(section.projectId)).map(({ id, projectId, name }) => ({ id, projectId, name })) };
}

/**
 * Throws TaskOrganizationError("missing") for another user's or a missing project; null adds an Inbox section.
 * `after` places it (Todoist's "Add section" between sections): after that section,
 * or first for null; the project's sections are then renumbered. Without it the
 * legacy rule stands (sortOrder 0, so name order among unplaced sections).
 */
export async function createSection(userId: string, projectId: string | null, name: string, after?: string | null) {
  const parsed = sectionInput.parse({ projectId, name });
  await assertTaskOrganization({ userId, projectId: parsed.projectId, sectionId: null });
  if (after === undefined) {
    const [section] = await db.insert(sections).values({ userId, ...parsed }).returning();
    return { id: section.id, projectId: section.projectId, name: section.name };
  }
  // Sorted here too (legacy order: sortOrder, then name) so the renumbering never depends on the driver.
  const order = (await getSectionsForUser(userId, parsed.projectId)).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)).map(section => section.id);
  const id = crypto.randomUUID();
  // An unknown `after` (deleted meanwhile) appends.
  order.splice(after === null ? 0 : order.includes(after) ? order.indexOf(after) + 1 : order.length, 0, id);
  await atomically([
    db.insert(sections).values({ id, userId, ...parsed, sortOrder: order.indexOf(id) }),
    ...order.filter(other => other !== id).map(other => db.update(sections).set({ sortOrder: order.indexOf(other) }).where(and(eq(sections.id, other), eq(sections.userId, userId)))),
  ]);
  return { id, projectId: parsed.projectId, name: parsed.name };
}

/** Section `•••` Edit: null for another user's or a missing section. */
export async function renameSection(userId: string, id: string, name: string) {
  const [section] = await db.update(sections).set({ name: sectionInput.shape.name.parse(name) }).where(and(eq(sections.id, id), eq(sections.userId, userId))).returning();
  return section ? { id: section.id, projectId: section.projectId, name: section.name } : null;
}

/** Member tasks stay in the project without a section (schema SET NULL). */
export async function deleteSection(userId: string, id: string) {
  const deleted = await db.delete(sections).where(and(eq(sections.id, id), eq(sections.userId, userId))).returning({ id: sections.id });
  return deleted.length > 0;
}

/**
 * Moves several tasks at once (legacy keyboard multi-select; ticket 15 bulk).
 * Moving a parent carries its children; moving a child alone makes it a root.
 * A single task is moved through updateTask (same rules plus the stale check).
 * Every selected task must be the user's ("Task not found", reason "missing")
 * before anything is written; the move, the detach and the new order (the
 * selection appended to the destination in its current order) commit as one
 * batch, so a retry re-applies the same values.
 */
export async function moveTasks(userId: string, ids: string[], input: TaskDestination) {
  const targets = taskDestination.shape.ids.parse([...new Set(ids)]);
  const data = taskDestination.omit({ ids: true }).parse(input);
  await assertTaskOrganization({ userId, ...data });
  const owned = await db.select().from(tasks).where(and(eq(tasks.userId, userId), inArray(tasks.id, targets))).orderBy(...manualOrder);
  if (owned.length !== targets.length) throw new TaskOrganizationError("Task not found", "missing");
  const destination = await db.select({ id: tasks.id, sortOrder: tasks.sortOrder }).from(tasks).where(and(eq(tasks.userId, userId), inCollection(data.projectId)));
  const start = Math.max(-1, ...destination.filter(task => !targets.includes(task.id)).map(task => task.sortOrder)) + 1;
  const detached = owned.filter(task => task.parentId && !targets.includes(task.parentId)).map(task => task.id);
  // Every descendant of a moved task goes with it (sub-tasks nest up to MAX_SUBTASK_DEPTH).
  const tree = taskTree(await ownedTaskTree(userId));
  const carried = [...new Set(targets.flatMap(id => subtreeIds(id, tree)))];
  await atomically([
    db.update(tasks).set({ ...data, updatedAt: new Date() }).where(and(eq(tasks.userId, userId), inArray(tasks.id, carried))),
    ...(detached.length ? [db.update(tasks).set({ parentId: null }).where(and(eq(tasks.userId, userId), inArray(tasks.id, detached)))] : []),
    ...owned.map((task, index) => db.update(tasks).set({ sortOrder: start + index }).where(and(eq(tasks.id, task.id), eq(tasks.userId, userId)))),
  ]);
}

/** Nesting joins the parent's project and section (updateTask enforces the rules). */
export async function setTaskParent(userId: string, taskId: string, parentId: string | null) {
  if (await updateTask(userId, { id: taskId, parentId }) === "missing") throw new Error("Task not found");
}
