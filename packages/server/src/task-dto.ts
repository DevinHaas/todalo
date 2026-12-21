// Client-safe JSON contract for task reads. Pure: no database imports, so the
// shared client may import these types. Every date is an explicit ISO-8601 UTC
// instant string (or null); clients interpret it in the viewer's local zone,
// exactly as the legacy Next client did with deserialized Date objects.
export interface TaskDto {
  id: string;
  title: string;
  description: string | null;
  status: "todo" | "in_progress" | "done";
  priority: number;
  projectId: string | null;
  /** Section within `projectId` (always null in the Inbox). */
  sectionId: string | null;
  parentId: string | null;
  dueDate: string | null;
  dueDateEnd: string | null;
  deadline: string | null;
  completedAt: string | null;
  labelIds: string[];
  /** ADR 0001 shape; `until` is an ISO instant or null. */
  recurrence: RecurrenceDto | null;
  /** Version the editor started from; edits send it back (stale-edit check). */
  updatedAt: string | null;
  /** List indicator; absent from copies cached before comments existed. */
  commentCount?: number;
  /** Ticket 31: the Plan's "oldest first". */
  createdAt?: string | null;
  /** Goals ticket 32: the last Keep in a Coach tidy-up (see staleTasks). */
  reviewedAt?: string | null;
  /**
   * Manual order, lowest first (ties: createdAt, then id). A client that keeps its own copy and only
   * merges changed rows (ADR 0009) can't take the order from a list's; absent from older cached copies.
   */
  sortOrder?: number;
}

/** How long a completed task stays in the API's Today collection (`recentCollection`). */
export const RECENTLY_COMPLETED_DAYS = 30;

/**
 * The collection the app keeps in memory (and on disk): every open task, tasks completed in the
 * last `days`, and older completed tasks an open tree still shows: ancestors of what is kept (the
 * sheet's breadcrumb) and completed children of open tasks (sub-task progress). Without the
 * window it grows with every task ever completed. Other screens read their own endpoints.
 */
export function recentCollection<T extends { id: string; parentId: string | null; status: string; completedAt: Date | string | null }>(all: readonly T[], now = new Date(), days = RECENTLY_COMPLETED_DAYS): T[] {
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  const byId = new Map(all.map(task => [task.id, task]));
  const kept = new Set(all.filter(task => task.status !== "done" || task.completedAt === null || new Date(task.completedAt).getTime() >= cutoff).map(task => task.id));
  for (const task of all) {
    // A completed child of an open parent counts toward its progress.
    if (!kept.has(task.id) && task.parentId && byId.get(task.parentId)?.status !== "done") kept.add(task.id);
  }
  for (const id of [...kept]) {
    // Every ancestor of a kept task, for its breadcrumb and tree.
    for (let parent = byId.get(id)?.parentId, guard = 0; parent && guard < 50; parent = byId.get(parent)?.parentId, guard++) kept.add(parent);
  }
  return all.filter(task => kept.has(task.id));
}

/** Goals ticket 32: what the Coach bar's "Tidy up" chip and the Weekly review send (coach-chat.ts tidyIntent). */
export const TIDY_PROMPT = "Tidy up my backlog";
/** Goals ticket 32: untouched this many days, an open task is stale (CONTEXT.md: stale). */
export const STALE_DAYS = 30;
type When = Date | string | null | undefined;
const at = (value: When) => value == null ? 0 : new Date(value).getTime();
export interface StaleCandidate { id: string; status: string; parentId: string | null; projectId: string | null; dueDate: When; updatedAt: When; reviewedAt?: When }
/**
 * Ticket 32: the stale tasks, oldest first, with their age in whole days: open,
 * top-level, without a date, and last touched (an edit, a Keep, or
 * an edit of one of its sub-tasks, which are judged with it) STALE_DAYS or more ago.
 */
export function staleTasks<T extends StaleCandidate>(tasks: readonly T[], now: Date): { task: T; days: number }[] {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const touched = new Map<string, number>();
  for (const task of tasks) {
    let root = task;
    for (let depth = 0; root.parentId && byId.has(root.parentId) && depth < 10; depth++) root = byId.get(root.parentId)!;
    touched.set(root.id, Math.max(touched.get(root.id) ?? 0, at(task.updatedAt), at(task.reviewedAt)));
  }
  const day = 24 * 60 * 60_000;
  return tasks.filter(task => task.status !== "done" && task.parentId === null && !task.dueDate && now.getTime() - touched.get(task.id)! >= STALE_DAYS * day)
    .map(task => ({ task, days: Math.floor((now.getTime() - touched.get(task.id)!) / day) }))
    .sort((a, b) => touched.get(a.task.id)! - touched.get(b.task.id)!);
}

export interface RecurrenceDto { n: number; unit: "day" | "week" | "month" | "year"; basedOn: "scheduled" | "completed"; until: string | null }

export interface TodayDto { tasks: TaskDto[]; openCount: number }

type DateLike = Date | string | null | undefined;
const iso = (value: DateLike) => value == null ? null : new Date(value).toISOString();

export interface TaskRecord {
  id: string; title: string; description: string | null; status: TaskDto["status"]; priority: number;
  projectId: string | null; sectionId?: string | null; parentId: string | null; dueDate: DateLike; dueDateEnd: DateLike;
  deadline: DateLike; completedAt: DateLike; labelIds: string[];
  recurrence?: { n: number; unit: RecurrenceDto["unit"]; basedOn: RecurrenceDto["basedOn"]; until?: DateLike } | null;
  updatedAt?: DateLike;
  commentCount?: number;
  createdAt?: DateLike;
  reviewedAt?: DateLike;
  sortOrder?: number | null;
}

/** Allow-lists fields: user IDs and calendar event IDs never leave the server. */
export function toTaskDto(task: TaskRecord): TaskDto {
  return {
    id: task.id, title: task.title, description: task.description, status: task.status, priority: task.priority,
    projectId: task.projectId, sectionId: task.sectionId ?? null, parentId: task.parentId, dueDate: iso(task.dueDate), dueDateEnd: iso(task.dueDateEnd),
    deadline: iso(task.deadline), completedAt: iso(task.completedAt), labelIds: [...task.labelIds],
    recurrence: task.recurrence ? { n: task.recurrence.n, unit: task.recurrence.unit, basedOn: task.recurrence.basedOn, until: iso(task.recurrence.until) } : null,
    updatedAt: iso(task.updatedAt), commentCount: task.commentCount ?? 0,
    createdAt: iso(task.createdAt), reviewedAt: iso(task.reviewedAt), sortOrder: task.sortOrder ?? 0,
  };
}

/** Reporting's read: a page of completed tasks, latest first; `next` is the `before` of the following page, null at the end. */
export interface CompletedDto { tasks: TaskDto[]; next: string | null }
