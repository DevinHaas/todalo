// Goals ticket 19: Coach Drafts in the database. The Coach only ever reaches
// saveDraft; tasks change only through resolveDraft, when the user accepts.
// Every read and write is scoped to the caller's userId.
import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@todalo/db";
import { coachDocuments, coachDraftItems, coachDrafts, goalProjects, goalTasks, labels, projects, taskAttachments, taskLabels, tasks, userSettings } from "@todalo/db/schema";
import { storeFile } from "./storage";
import { atomically, completeTasks, deleteTasks } from "./bulk";
import { getCalendarEventsForUser } from "./calendar-connections";
import { getGoalLinks } from "./goals";
import { getOrganizationDestinations, moveTasks } from "./organization";
import { getRitualSettings } from "./rituals";
import { getCurrentSeason } from "./seasons";
import { syncToCalendar } from "./tasks";
import { planDecline, type AcceptedWrite, type DayContext, type DraftChanges, type DraftRecord, type DraftTask, type NewDraft } from "./drafts";
import type { DraftRevision } from "./coach-chat";

// Ticket 31: priority and createdAt rank the tasks to plan.
const taskColumns = {
  id: tasks.id, title: tasks.title, status: tasks.status, projectId: tasks.projectId, parentId: tasks.parentId, dueDate: tasks.dueDate, dueDateEnd: tasks.dueDateEnd, updatedAt: tasks.updatedAt,
  priority: tasks.priority, createdAt: tasks.createdAt,
  // Ticket 32: what makes a task stale.
  reviewedAt: tasks.reviewedAt,
};

/** `due` narrows the tasks to those due in [from, to) (the nudges' "today"). */
export async function getDayContext(userId: string, due?: { from: Date; to: Date }): Promise<DayContext> {
  // Ticket 28: the events Today shows (enabled calendars, accounts showing events, no echoes of our own tasks).
  // Ticket 30: and the projects and sections a chat move may use.
  // Coach actions: and the labels, each task's by name.
  const [rows, current, links, rituals, events, [settings], destinations, names, tagged] = await Promise.all([
    db.select(taskColumns).from(tasks).where(and(eq(tasks.userId, userId), due && gte(tasks.dueDate, due.from), due && lt(tasks.dueDate, due.to))),
    getCurrentSeason(userId), getGoalLinks(userId), getRitualSettings(userId), getCalendarEventsForUser(userId),
    db.select({ share: userSettings.coachShareEventTitles }).from(userSettings).where(eq(userSettings.userId, userId)),
    getOrganizationDestinations(userId),
    db.select({ id: labels.id, name: labels.name }).from(labels).where(eq(labels.userId, userId)).orderBy(labels.sortOrder, labels.name),
    db.select({ taskId: taskLabels.taskId, labelId: taskLabels.labelId }).from(taskLabels).where(eq(taskLabels.userId, userId)),
  ]);
  const labelName = new Map(names.map(label => [label.id, label.name]));
  const labelsOf = new Map<string, string[]>();
  for (const link of tagged) labelsOf.set(link.taskId, [...labelsOf.get(link.taskId) ?? [], labelName.get(link.labelId) ?? ""].filter(Boolean));
  return {
    tasks: rows.map(row => ({ ...row, labels: labelsOf.get(row.id) ?? [] })), links, labels: names.map(label => label.name),
    goals: (current?.goals ?? []).map(goal => ({ goalId: goal.goalId, title: goal.title, tier: goal.tier, archivedAt: goal.archivedAt })),
    fixedTaskIds: Object.values(rituals.taskIds).filter(id => id !== null),
    events: events.map(({ title, start, end, allDay }) => ({ title, start, end, allDay })),
    shareEventTitles: settings?.share ?? false,
    destinations,
  };
}

export const getDraftTasks = (userId: string, ids: string[]): Promise<DraftTask[]> =>
  ids.length ? db.select(taskColumns).from(tasks).where(and(eq(tasks.userId, userId), inArray(tasks.id, ids))) : Promise.resolve([]);

/** The user's open drafts (or one of them), with every item in order. */
export async function getOpenDrafts(userId: string, draftId?: string): Promise<DraftRecord[]> {
  const drafts = await db.select().from(coachDrafts)
    .where(and(eq(coachDrafts.userId, userId), eq(coachDrafts.status, "open"), draftId ? eq(coachDrafts.id, draftId) : undefined)).orderBy(asc(coachDrafts.createdAt));
  if (!drafts.length) return [];
  const items = await db.select().from(coachDraftItems)
    .where(and(eq(coachDraftItems.userId, userId), inArray(coachDraftItems.draftId, drafts.map(draft => draft.id)))).orderBy(asc(coachDraftItems.position));
  // ponytail: the "horizon" op was removed 2026-12-15; an open draft saved before then drops those items (never applied as a schedule change).
  // Delete this filter (and "horizon" from the schema's op enum) once no open draft holds one.
  const current = items.filter((item): item is typeof item & { op: Exclude<typeof item.op, "horizon"> } => item.op !== "horizon");
  return drafts.map(draft => ({ ...draft, items: current.filter(item => item.draftId === draft.id) }));
}

/** New items as rows of draft `draftId`, from `offset` on. */
function itemRows(userId: string, draftId: string, newItems: NewDraft["items"], offset = 0) {
  const ids = newItems.map(() => crypto.randomUUID());
  // Ticket 29: a sub-task or attachment under a new task of this draft points at that task's item; coach actions: a task in a new project at that project's.
  return newItems.map(({ parentIndex, projectIndex, ...item }, index) => ({
    ...item, criteria: item.criteria ?? null, changes: item.changes ?? null, parentItemId: parentIndex === undefined ? null : ids[parentIndex]!, id: ids[index]!, userId, draftId, position: offset + index, state: "pending" as const,
    ...(projectIndex !== undefined && item.place && { place: { ...item.place, projectItemId: ids[projectIndex]! } }),
  }));
}

/** Stores a new draft, closing the open one of the same kind and period in the same batch. */
export async function saveDraft(userId: string, draft: NewDraft): Promise<DraftRecord> {
  const id = crypto.randomUUID();
  const items = itemRows(userId, id, draft.items);
  const writes: BatchItem<"pg">[] = [
    db.update(coachDrafts).set({ status: "closed" }).where(and(eq(coachDrafts.userId, userId), eq(coachDrafts.kind, draft.kind), eq(coachDrafts.period, draft.period), eq(coachDrafts.status, "open"))),
    db.insert(coachDrafts).values({ id, userId, kind: draft.kind, period: draft.period, summary: draft.summary, overflow: draft.overflow ?? null }),
  ];
  if (items.length) writes.push(db.insert(coachDraftItems).values(items));
  await atomically(writes);
  return (await getOpenDrafts(userId, id))[0]!;
}

/**
 * 2026-12 interactive planning: the Coach's next proposals join the open draft being planned, so the
 * user keeps deciding item by item while the conversation goes on. A newer change to an existing task
 * replaces (declines) its older pending one; new overflow replaces the old.
 */
export async function extendDraft(userId: string, draft: DraftRecord, add: Pick<NewDraft, "summary" | "items" | "overflow">): Promise<DraftRecord> {
  const own = (item: { taskId: string | null; op: string }) => item.taskId && item.op !== "subtask" && item.op !== "attach" ? item.taskId : null;
  const next = new Set(add.items.map(own).filter(Boolean));
  const replaced = draft.items.filter(item => item.state === "pending" && next.has(own(item))).map(item => item.id);
  const writes: BatchItem<"pg">[] = [];
  const set = { ...(add.summary && { summary: add.summary }), ...(add.overflow?.length && { overflow: add.overflow }) };
  if (Object.keys(set).length) writes.push(db.update(coachDrafts).set(set).where(and(eq(coachDrafts.id, draft.id), eq(coachDrafts.userId, userId))));
  if (add.items.length) writes.push(db.insert(coachDraftItems).values(itemRows(userId, draft.id, add.items, draft.items.length)));
  if (replaced.length) writes.push(db.update(coachDraftItems).set({ state: "declined" }).where(and(eq(coachDraftItems.userId, userId), eq(coachDraftItems.draftId, draft.id), inArray(coachDraftItems.id, replaced))));
  await atomically(writes);
  return (await getOpenDrafts(userId, draft.id))[0]!;
}

/**
 * Accepts and declines items in one batch: new tasks (linked to their goal)
 * and time changes, the items' states, and the draft closed once nothing is
 * pending. Only then the calendar push, task by task (the existing sync).
 * ponytail: the caller's stale check (planAccept) and this batch are separate
 * statements (no neon-http interactive transactions); an edit landing in
 * between is last-write-wins, as in updateTask.
 * Ticket 30: after the batch, moves to another place, completions and deletions
 * go through the app's own commands (moveTasks, completeTasks, deleteTasks:
 * recurring tasks advance, sub-tasks move and go along, calendar events follow).
 * ponytail: those run after the items are marked accepted; a failure there
 * leaves the item accepted with the task unchanged (the toast says the accept
 * failed, and the task is still there to change by hand).
 * Coach actions: new projects (linked to their goal) and labels in the batch,
 * the project's ID kept on its item (`place`) for tasks accepted later; new
 * tasks go to their place; an edit sets title, status and priority; labels
 * are added (created when missing, by name, case aside) and removed.
 */
export async function resolveDraft(userId: string, draft: DraftRecord, { accepted, declined }: { accepted: AcceptedWrite[]; declined: string[] }, timeZone?: string) {
  const writes: BatchItem<"pg">[] = [];
  const touched: string[] = [];
  // Ticket 29: what sub-tasks and attachments need: their existing parents' place and the documents' bytes.
  const parentIds = [...new Set(accepted.flatMap(write => write.op === "subtask" && write.parentId ? [write.parentId] : []))];
  const documentIds = [...new Set(accepted.flatMap(write => write.documentId ? [write.documentId] : []))];
  const named = accepted.some(write => write.op === "label" || write.changes?.addLabels?.length || write.changes?.removeLabels?.length);
  const [parents, documents, owned] = await Promise.all([
    parentIds.length ? db.select({ id: tasks.id, projectId: tasks.projectId, sectionId: tasks.sectionId }).from(tasks).where(and(eq(tasks.userId, userId), inArray(tasks.id, parentIds))) : [],
    documentIds.length ? db.select().from(coachDocuments).where(and(eq(coachDocuments.userId, userId), inArray(coachDocuments.id, documentIds))) : [],
    named ? db.select({ id: labels.id, name: labels.name }).from(labels).where(eq(labels.userId, userId)) : [],
  ]);
  // Coach actions: labels by name (created in this batch when missing), and what an item sets on its task.
  const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const labelIds = new Map(owned.map(label => [key(label.name), label.id]));
  const labelId = (name: string) => {
    let id = labelIds.get(key(name));
    if (!id) { id = crypto.randomUUID(); labelIds.set(key(name), id); writes.push(db.insert(labels).values({ id, userId, name })); }
    return id;
  };
  const mark = (taskId: string, changes: DraftChanges | null | undefined) => {
    const add = [...new Set(changes?.addLabels?.map(labelId) ?? [])];
    const remove = (changes?.removeLabels ?? []).flatMap(name => labelIds.get(key(name)) ?? []);
    if (add.length) writes.push(db.insert(taskLabels).values(add.map(id => ({ userId, taskId, labelId: id }))).onConflictDoNothing());
    if (remove.length) writes.push(db.delete(taskLabels).where(and(eq(taskLabels.userId, userId), eq(taskLabels.taskId, taskId), inArray(taskLabels.labelId, remove))));
  };
  const fields = (changes: DraftChanges | null | undefined) => ({
    ...(changes?.title && { title: changes.title }), ...(changes?.status && { status: changes.status }), ...(changes?.priority && { priority: changes.priority }),
  });
  // A new project's ID by its item (created in this batch or accepted earlier), and a place with it filled in.
  const madeProjects = new Map(draft.items.flatMap(item => item.op === "project" && item.state === "accepted" && item.place?.projectId ? [[item.id, item.place.projectId] as const] : []));
  const placeOf = (place: AcceptedWrite["place"]) => place?.projectItemId ? { projectId: madeProjects.get(place.projectItemId) ?? null, sectionId: null } : { projectId: place?.projectId ?? null, sectionId: place?.sectionId ?? null };
  // A new task's ID by its item, for what goes under it (created in this batch or accepted earlier).
  const created = new Map(draft.items.flatMap(item => item.taskId && item.state === "accepted" ? [[item.id, item.taskId] as const] : []));
  const parentOf = (write: AcceptedWrite) => write.parentId ?? created.get(write.parentItemId ?? "") ?? null;
  const completed: string[] = [], deleted: string[] = [];
  for (const write of accepted) {
    const times = { dueDate: write.dueDate, dueDateEnd: write.dueDateEnd };
    if (write.op === "complete" || write.op === "delete") (write.op === "complete" ? completed : deleted).push(write.taskId!);
    // Ticket 32: a Keep is not an edit: only the stamp that makes the task fresh again (updatedAt stays, open editors stay valid).
    else if (write.op === "keep") writes.push(db.update(tasks).set({ reviewedAt: new Date(), updatedAt: sql`${tasks.updatedAt}` }).where(and(eq(tasks.id, write.taskId!), eq(tasks.userId, userId))));
    else if (write.op === "project") {
      const projectId = crypto.randomUUID();
      writes.push(db.insert(projects).values({ id: projectId, userId, name: write.title }));
      if (write.goalId) writes.push(db.insert(goalProjects).values({ userId, goalId: write.goalId, projectId }).onConflictDoNothing());
      writes.push(db.update(coachDraftItems).set({ place: { projectId, sectionId: null, label: write.title } }).where(and(eq(coachDraftItems.id, write.itemId), eq(coachDraftItems.userId, userId))));
      madeProjects.set(write.itemId, projectId);
    } else if (write.op === "label") labelId(write.title);
    else if (write.op === "subtask") {
      const parentId = parentOf(write);
      // A sub-task of a new task of this draft goes where that task went.
      const place = parents.find(row => row.id === parentId) ?? placeOf(draft.items.find(item => item.id === write.parentItemId)?.place);
      const taskId = crypto.randomUUID();
      writes.push(db.insert(tasks).values({ id: taskId, userId, title: write.title, parentId, projectId: place.projectId, sectionId: place.sectionId, ...fields(write.changes) }));
      writes.push(db.update(coachDraftItems).set({ taskId }).where(and(eq(coachDraftItems.id, write.itemId), eq(coachDraftItems.userId, userId))));
      created.set(write.itemId, taskId);
      mark(taskId, write.changes);
    } else if (write.op === "attach") {
      const taskId = parentOf(write);
      const document = documents.find(row => row.id === write.documentId);
      if (taskId && document) writes.push(db.insert(taskAttachments).values({ userId, taskId, name: document.name, mediaType: document.mediaType, byteSize: document.byteSize, content: await storeFile(Buffer.from(document.content, "base64")) }));
    } else if (write.taskId) {
      // New times (unless only its place changes, after the batch) and, coach actions, what the item sets.
      const dated = write.op !== "edit" && !write.place?.keepsDate;
      const set = { ...(dated && times), ...fields(write.changes) };
      if (Object.keys(set).length) writes.push(db.update(tasks).set({ ...set, updatedAt: new Date() }).where(and(eq(tasks.id, write.taskId), eq(tasks.userId, userId))));
      if (dated || write.changes?.title) touched.push(write.taskId);
      mark(write.taskId, write.changes);
    } else {
      // A new task lands in its place (the Inbox by default; without a date when it keeps none); the item keeps pointing at it.
      const taskId = crypto.randomUUID();
      writes.push(db.insert(tasks).values({ id: taskId, userId, title: write.title, ...(!write.place?.keepsDate && times), ...placeOf(write.place), ...fields(write.changes) }));
      mark(taskId, write.changes);
      // Ticket 23: a drafted milestone is the goal link with its done criteria (milestones.ts).
      const milestoneCriteria = write.criteria?.map(text => ({ text, done: false })) ?? null;
      if (write.goalId) writes.push(db.insert(goalTasks).values({ userId, goalId: write.goalId, taskId, milestoneCriteria }).onConflictDoNothing());
      writes.push(db.update(coachDraftItems).set({ taskId }).where(and(eq(coachDraftItems.id, write.itemId), eq(coachDraftItems.userId, userId))));
      created.set(write.itemId, taskId);
      touched.push(taskId);
    }
  }
  const decide = (ids: string[], state: "accepted" | "declined") => {
    if (ids.length) writes.push(db.update(coachDraftItems).set({ state }).where(and(eq(coachDraftItems.userId, userId), eq(coachDraftItems.draftId, draft.id), inArray(coachDraftItems.id, ids))));
  };
  decide(accepted.map(write => write.itemId), "accepted");
  decide(declined, "declined");
  const decided = new Set([...accepted.map(write => write.itemId), ...declined]);
  // Ticket 28: a draft with overflow still to answer stays open.
  if (!draft.overflow?.length && draft.items.every(item => item.state !== "pending" || decided.has(item.id))) {
    writes.push(db.update(coachDrafts).set({ status: "closed" }).where(and(eq(coachDrafts.id, draft.id), eq(coachDrafts.userId, userId))));
  }
  await atomically(writes);
  for (const write of accepted) if (write.op === "move" && write.place) await moveTasks(userId, [write.taskId!], placeOf(write.place));
  for (const taskId of touched) await syncToCalendar(userId, taskId);
  // The accept is the user's confirmation, also of a milestone's open done criteria.
  if (completed.length) await completeTasks(userId, completed.map(id => ({ id })), undefined, true, timeZone);
  if (deleted.length) await deleteTasks(userId, deleted);
  // The new projects by their item, so the Coach bar can open the one it showed while pending.
  return Object.fromEntries(madeProjects);
}

/** Ticket 28: the overflow answered (scheduled or dropped); the draft closes when nothing else is pending. */
export async function settleOverflow(userId: string, draft: DraftRecord) {
  const done = draft.items.every(item => item.state !== "pending");
  await db.update(coachDrafts).set({ overflow: null, ...(done && { status: "closed" as const }) }).where(and(eq(coachDrafts.id, draft.id), eq(coachDrafts.userId, userId)));
}

/**
 * The Coach revised pending items of an open draft from the chat: new times
 * and names in one batch; dropped ones (with what goes under them) declined as
 * the Decline button does, closing the draft when nothing is left.
 * ponytail: two statements when both kinds come at once (no interactive transactions).
 */
export async function reviseDraft(userId: string, draft: DraftRecord, revisions: readonly DraftRevision[]) {
  const writes: BatchItem<"pg">[] = revisions.filter(revision => !revision.drop && (revision.startAt || revision.rename || revision.place !== undefined)).map(revision => db.update(coachDraftItems)
    .set({ ...(revision.startAt && { startAt: revision.startAt, endAt: revision.endAt ?? null }), ...(revision.rename && { title: revision.rename }), ...(revision.place !== undefined && { place: revision.place }) })
    .where(and(eq(coachDraftItems.id, revision.itemId), eq(coachDraftItems.userId, userId), eq(coachDraftItems.draftId, draft.id), eq(coachDraftItems.state, "pending"))));
  if (writes.length) await atomically(writes);
  const dropped = revisions.filter(revision => revision.drop).map(revision => revision.itemId);
  const declined = dropped.length ? planDecline(draft, dropped) : [];
  if (declined !== "missing" && declined.length) await resolveDraft(userId, draft, { accepted: [], declined });
}
