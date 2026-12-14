import { describe, expect, it } from "vitest";
import type { DraftItemDto } from "../../../packages/server/src/drafts";
import { landsOn, pendingChanges } from "./pending-changes";

const item = (fields: Partial<DraftItemDto>): DraftItemDto => ({
  id: "i", op: "add", taskId: "t", title: "Task", start: new Date(2026, 1, 9, 9).toISOString(), end: null, goalId: null, reason: "", state: "pending", ...fields,
});
const today = "2026-02-09";

describe("landsOn", () => {
  it("is true for a task the draft places or moves onto the day", () => {
    expect(landsOn(item({}), today)).toBe(true);
    expect(landsOn(item({ op: "move" }), today)).toBe(true);
  });

  it("is false for another day, other changes, a move that keeps the date, or no change", () => {
    expect(landsOn(item({ start: new Date(2026, 1, 10, 9).toISOString() }), today)).toBe(false);
    expect(landsOn(item({ op: "complete" }), today)).toBe(false);
    expect(landsOn(item({ op: "move", place: { projectId: "p", sectionId: null, label: "P", keepsDate: true } }), today)).toBe(false);
    expect(landsOn(undefined, today)).toBe(false);
  });
});

describe("pendingChanges (2026-12 interactive planning)", () => {
  it("knows each item's draft and carries the decide for the views; decided items are left out", () => {
    const decide = () => undefined;
    const draft = { id: "d", kind: "chat" as const, period: today, summary: "", createdAt: "", items: [item({ id: "a" }), item({ id: "b", taskId: "u", state: "accepted" }), item({ id: "c", taskId: null })] };
    const pending = pendingChanges([draft], decide);
    expect(pending.draftOf.get("c")).toBe("d");
    expect(pending.decide).toBe(decide);
    expect([...pending.byTask.keys()]).toEqual(["t"]);
    expect(pending.added.map(row => row.id)).toEqual(["c"]);
    expect(pendingChanges([draft]).decide).toBeUndefined();
  });
});
