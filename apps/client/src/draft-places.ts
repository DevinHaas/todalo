// Where a Coach draft's changes show in the app. The Coach bar opens the page
// when they all show in one place, and links each place when there are several;
// the bar stays open either way.
import type { DraftDto } from "../../../packages/server/src/drafts";
import { dayKey } from "./schedule";

/** `day`: Today or Upcoming opened on that day's calendar, for a change with a time slot (the first one). */
export interface DraftPlaceLink { path: string; label: string; day?: string }

/** A new project's page while it is only a pending change (project-screens.tsx). */
export const PENDING_PROJECT = "coach-";
export const pendingProjectPath = (itemId: string) => `/projects/${PENDING_PROJECT}${itemId}`;

/**
 * The places, in draft order: a new project (and what goes into it), a project or the Inbox a task
 * goes to, Today or Upcoming for a new day or time (with a time: on the calendar), an existing task for what goes under it. Completing,
 * deleting, re-sorting and keeping show on the task wherever it is, so they name no place.
 */
export function draftPlaces(draft: Pick<DraftDto, "items">, today: string): DraftPlaceLink[] {
  const byId = new Map(draft.items.map(item => [item.id, item]));
  const places = new Map<string, string>();
  const days = new Map<string, string>();
  for (const item of draft.items) {
    if (item.state !== "pending") continue;
    const into = item.place?.projectItemId ? byId.get(item.place.projectItemId) : undefined;
    const project = item.op === "project" ? item : into?.op === "project" ? into : undefined;
    if (project) places.set(pendingProjectPath(project.id), project.title);
    else if (item.place && !item.end) places.set(item.place.projectId ? `/projects/${encodeURIComponent(item.place.projectId)}` : "/inbox", item.place.projectId ? item.place.label.split(" › ")[0]! : "Inbox");
    // A time slot shows on the calendar, also for a task going into a project.
    else if (item.op === "add" || item.op === "move" || item.op === "remove") {
      const day = dayKey(new Date(item.start));
      const path = day === today ? "/today" : "/upcoming";
      places.set(path, day === today ? "Today" : "Upcoming");
      // Scheduling: the calendar, where the time slot shows.
      if (item.end && !days.has(path)) days.set(path, day);
    } else if ((item.op === "subtask" || item.op === "attach") && item.parentId) places.set(`/tasks/${encodeURIComponent(item.parentId)}`, "The task");
  }
  return [...places].map(([path, label]) => ({ path, label, ...(days.has(path) && { day: days.get(path)! }) }));
}
