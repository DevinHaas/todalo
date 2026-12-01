import { describe, expect, it } from "vitest";
import type { DraftItemDto } from "../../../packages/server/src/drafts";
import { draftPlaces } from "./draft-places";

const item = (fields: Partial<DraftItemDto>): DraftItemDto => ({
  id: "i", op: "add", taskId: null, title: "Task", start: new Date(2026, 1, 9, 9).toISOString(), end: null, goalId: null, reason: "", state: "pending", ...fields,
});
const today = "2026-02-09";

describe("draftPlaces", () => {
  it("names one place for a new project and its tasks", () => {
    const items = [
      item({ id: "p", op: "project", title: "Thesis" }),
      item({ id: "a", place: { projectId: null, sectionId: null, label: "Thesis", keepsDate: true, projectItemId: "p" } }),
      item({ id: "s", op: "subtask", parentItemId: "a" }),
    ];
    expect(draftPlaces({ items }, today)).toEqual([{ path: "/projects/coach-p", label: "Thesis" }]);
  });

  it("lists each place once, in order, and leaves out decided items and in-place changes", () => {
    const items = [
      item({ id: "a", place: { projectId: "x 1", sectionId: "s", label: "Health › Errands" } }),
      item({ id: "b" }),
      item({ id: "c", start: new Date(2026, 1, 11, 9).toISOString(), end: new Date(2026, 1, 11, 10).toISOString() }),
      item({ id: "d", op: "complete", taskId: "t" }),
      item({ id: "e", place: { projectId: null, sectionId: null, label: "Inbox" }, state: "accepted" }),
      item({ id: "f", op: "subtask", parentId: "t" }),
    ];
    expect(draftPlaces({ items }, today)).toEqual([
      { path: "/projects/x%201", label: "Health" }, { path: "/today", label: "Today" }, { path: "/upcoming", label: "Upcoming", day: "2026-02-11" }, { path: "/tasks/t", label: "The task" },
    ]);
  });
});
