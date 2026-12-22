import type { MutationOptions, QueryClient } from "@tanstack/react-query";
import { subtreeHeight, subtreeIds, ancestorIds, taskTree } from "../../../packages/db/src/task-parent-validation";
import { reorderTasks, type BulkTransport, type Destination, type ReorderPosition } from "./bulk";
import { AccountTransportError } from "./errors";
import { optimistic, type Write } from "./optimistic";
import type { OrganizationChange, OrganizationTransport } from "./organization";
import { movedDetails, parseDayKey, smartRank } from "./schedule";
import { taskChanges, taskKeys, type TaskDto, type TaskTransport } from "./tasks";

// Move by keyboard (Shift+Space), without the DOM: the places a picked-up task may land in the
// list on screen, and the one write a drop makes. keyboard-carry.ts reads the page and draws it.

/**
 * How deep a task can be nested by keyboard: a sub-task and its sub-task. Stricter than the
 * app's MAX_SUBTASK_DEPTH (3), which older and imported tasks may use.
 */
export const KEYBOARD_LEVELS = 2;

/** `manual`: hand order. `smart`: by day and time, then hand order. `sorted`: by a field, so only nesting and groups can change. */
export type ListOrder = "manual" | "smart" | "sorted";
/** What a group of rows stands for: `section:<id>` (`section:` for none), `day:YYYY-MM-DD`; null can't be moved into. */
export type GroupTarget = string | null;
/** A row as shown: its indent, which can be less than its real depth when its parent isn't listed. */
export interface MoveRow { id: string; depth: number }
export interface MoveGroup { target: GroupTarget; rows: MoveRow[] }

/** One drop's change. */
export interface MovePlan {
  task: TaskDto;
  /** YYYY-MM-DD: the task keeps its time of day and length. */
  day?: string;
  organize?: OrganizationChange;
  /** Project and section after `organize`, for the task and its sub-tasks. */
  place?: Destination;
  reorder?: { anchorId: string; position: ReorderPosition };
}
/** A place to drop: before the group's `index`-th row (the picked-up rows not counted), at `depth`. */
export interface MoveSlot { group: number; index: number; depth: number; parentId: string | null; /** Where it was picked up. */ origin: boolean; plan: MovePlan }

type Rank = [number, number, number];
const compare = (a: Rank, b: Rank) => a[0] === b[0] ? a[1] - b[1] || a[2] - b[2] : a[0] - b[0];

/**
 * Every place the task may land, top to bottom and shallow to deep. Only places where it will
 * still be after the lists refresh are offered: never next to a task its sort order puts it away
 * from, inside itself, under a completed task, or deeper than KEYBOARD_LEVELS.
 */
export function moveSlots(id: string, groups: MoveGroup[], tasks: TaskDto[], order: ListOrder): MoveSlot[] {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const task = byId.get(id);
  const from = groups.findIndex(group => group.rows.some(row => row.id === id));
  if (!task || from < 0) return [];
  const tree = taskTree(tasks);
  const height = subtreeHeight(id, tree), carried = new Set(subtreeIds(id, tree));
  const start = groups[from]!.rows.findIndex(row => row.id === id);
  const own = groups[from]!.rows[start]!;
  // The picked-up task and the sub-tasks listed under it leave the list; the rest is what it can land between.
  let end = start + 1;
  while (end < groups[from]!.rows.length && groups[from]!.rows[end]!.depth > own.depth) end++;
  const slots: MoveSlot[] = [];
  groups.forEach((group, groupIndex) => {
    const here = groupIndex === from;
    if (!here && group.target === null) return;
    const rows = here ? [...group.rows.slice(0, start), ...group.rows.slice(end)] : group.rows;
    const day = !here && group.target?.startsWith("day:") ? group.target.slice(4) : undefined;
    const section = !here && group.target?.startsWith("section:") ? group.target.slice(8) || null : undefined;
    const dated = day ? { ...task, dueDate: movedDetails(task, parseDayKey(day)).dueDate } : task;
    for (let index = 0; index <= rows.length; index++) {
      const above = rows[index - 1], below = rows[index];
      const deepest = above ? above.depth + 1 : 0;
      for (let depth = below?.depth ?? 0; depth <= deepest; depth++) {
        const origin = here && index === start && depth === own.depth;
        // The parent: the nearest row above that is one level out. A top row whose parent isn't listed keeps it.
        let at = index - 1;
        while (at >= 0 && rows[at]!.depth >= depth) at--;
        const listed = depth > 0 ? byId.get(rows[at]?.id ?? "") : undefined;
        if (depth > 0 && !listed) continue;
        const parentId = listed?.id ?? (own.depth === 0 && section === undefined ? task.parentId : null);
        if (!origin && listed && (listed.status === "done" || carried.has(listed.id)
          || (parentId !== task.parentId && ancestorIds(listed.id, tree).length + 1 + height > KEYBOARD_LEVELS))) continue;
        // Its neighbours at that level, under the same parent.
        let before = index - 1;
        while (before >= 0 && rows[before]!.depth > depth) before--;
        const previous = before >= 0 && rows[before]!.depth === depth ? byId.get(rows[before]!.id) : undefined;
        const next = below?.depth === depth ? byId.get(below.id) : undefined;
        const place: Destination = listed ? { projectId: listed.projectId, sectionId: listed.sectionId ?? null }
          : { projectId: task.projectId, sectionId: section === undefined ? task.sectionId ?? null : section };
        const moved = parentId !== task.parentId || !here;
        let reorder: MovePlan["reorder"];
        if (!origin && order === "sorted") {
          // The sort decides the position: one place per parent, after its last sub-task.
          if (!moved || next) continue;
        } else if (!origin) {
          const rank = (item: TaskDto): Rank => order === "smart" ? smartRank(item) : [0, 0, 0];
          const mine = rank(dated);
          const after = previous ? compare(rank(previous), mine) : -1, ahead = next ? compare(mine, rank(next)) : -1;
          if (after > 0 || ahead > 0) continue;
          // Hand order is kept per project (and the Inbox): only a task of the same one can be the anchor.
          const peer = (item: TaskDto | undefined, tie: boolean) => tie && item && item.projectId === place.projectId ? item : undefined;
          const lead = peer(previous, after === 0), follow = peer(next, ahead === 0);
          if (lead) reorder = { anchorId: lead.id, position: "after" };
          else if (follow) reorder = { anchorId: follow.id, position: "before" };
          else if (after === 0 || ahead === 0) continue;
        }
        const organize: OrganizationChange | undefined = parentId !== task.parentId
          ? parentId === null && section !== undefined && section !== (task.sectionId ?? null) ? place : { parentId }
          : parentId === null && section !== undefined && section !== (task.sectionId ?? null) ? place : undefined;
        slots.push({ group: groupIndex, index, depth, parentId, origin, plan: origin ? { task } : { task, ...day && { day }, ...organize && { organize, place }, ...reorder && { reorder } } });
      }
    }
  });
  return slots;
}

/** ↑ and ↓: the next place in that direction, at the level nearest to `wanted`. */
export function stepSlot(slots: MoveSlot[], current: MoveSlot, step: 1 | -1, wanted: number): MoveSlot | undefined {
  const order = (slot: MoveSlot) => slot.group - current.group || slot.index - current.index;
  const ahead = slots.filter(slot => Math.sign(order(slot)) === step);
  const nearest = step > 0 ? ahead[0] : ahead[ahead.length - 1];
  return nearest && ahead.filter(slot => slot.group === nearest.group && slot.index === nearest.index)
    .reduce((best, slot) => Math.abs(slot.depth - wanted) < Math.abs(best.depth - wanted) ? slot : best);
}
/** ← and →: one level out or in at the same place. */
export const levelSlot = (slots: MoveSlot[], current: MoveSlot, step: 1 | -1) => {
  const levels = slots.filter(slot => slot.group === current.group && slot.index === current.index && Math.sign(slot.depth - current.depth) === step);
  return step > 0 ? levels[0] : levels[levels.length - 1];
};

/** A sidebar row as a place to drop (its link's path); null when tasks can't go there, or it is already there. */
export function sidebarPlan(task: TaskDto, path: string, today: string): MovePlan | null {
  if (path === "/today") return { task, day: today };
  const project = path.match(/^\/projects\/([^/]+)$/)?.[1];
  if (path !== "/inbox" && !project) return null;
  const place = { projectId: project ? decodeURIComponent(project) : null, sectionId: null };
  return place.projectId === task.projectId ? { task } : { task, organize: place, place };
}

export const changesAnything = (plan: MovePlan) => Boolean(plan.day || plan.organize || plan.reorder);

/** The task lists after the move: the task (and its sub-tasks' project and section) changed and in its new position. */
export function applyMove({ task, day, organize, place, reorder }: MovePlan): (tasks: TaskDto[]) => TaskDto[] {
  return tasks => {
    const under = new Set(subtreeIds(task.id, taskTree(tasks)));
    const dates = day ? movedDetails(task, parseDayKey(day)) : null;
    const changed = tasks.map(item => !under.has(item.id) ? item : {
      ...item, ...place,
      ...item.id === task.id && { ...dates && { dueDate: dates.dueDate, dueDateEnd: dates.dueDateEnd }, ...organize && { parentId: "parentId" in organize ? organize.parentId : null } },
    });
    return reorder ? reorderTasks(changed, task.id, reorder.anchorId, reorder.position) : changed;
  };
}

/**
 * A drop is one optimistic write: date, then parent or section, then order, each from the version
 * the one before saved. A failure takes the whole move back and the refresh shows what was kept.
 */
export function moveMutation(transports: { tasks: Pick<TaskTransport, "update">; organization: Pick<OrganizationTransport, "organize">; bulk: Pick<BulkTransport, "reorder"> }, cache: QueryClient, userId: string) {
  const user = taskKeys.user(userId);
  return {
    mutationFn: async ({ task, day, organize, reorder }: MovePlan) => {
      const found = <T,>(result: T | null | false): T => { if (!result) throw new AccountTransportError("TASK_NOT_FOUND"); return result; };
      let current = task;
      if (day) current = found(await transports.tasks.update(task.id, movedDetails(task, parseDayKey(day))));
      if (organize) found(await transports.organization.organize(task.id, { ...organize, updatedAt: current.updatedAt ?? "" }));
      if (reorder) found(await transports.bulk.reorder(task.id, reorder));
    },
    ...optimistic<MovePlan>(cache, {
      apply: plan => taskChanges(userId, applyMove(plan)),
      refresh: () => [{ queryKey: taskKeys.today(userId) }, ...["task", "project", "metadata", "search", "goals"].map(name => ({ queryKey: [...user, name] }))],
    }),
    meta: { action: ({ task }: MovePlan) => `move "${task.title}"` },
  } satisfies MutationOptions<void, Error, MovePlan, Write>;
}
