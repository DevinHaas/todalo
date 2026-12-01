import { describe, expect, it } from "vitest";
import type { CoachMessage } from "./coach";
import { canRate, energyProfile, ratingFor, taskOccurrence, withEnergy, type EnergyFact } from "./energy";

const now = new Date("2026-02-18T12:00:00Z");
const fact = (title: string, rating: EnergyFact["rating"], occurrence: string, extra: Partial<EnergyFact> = {}): EnergyFact =>
  ({ title, kind: "task", project: null, occurrence: new Date(occurrence), allDay: false, rating, ...extra });

describe("the rated occurrence", () => {
  it.each([
    { name: "a dated task: its due date", task: { dueDate: "2026-02-18T08:00:00Z", completedAt: null }, out: "2026-02-18T08:00:00Z" },
    { name: "a dated done task: still its due date", task: { dueDate: "2026-02-18T08:00:00Z", completedAt: "2026-02-17T09:00:00Z" }, out: "2026-02-18T08:00:00Z" },
    { name: "an undated done task: its completion", task: { dueDate: null, completedAt: "2026-02-17T09:00:00Z" }, out: "2026-02-17T09:00:00Z" },
    { name: "an undated open task: none", task: { dueDate: null, completedAt: null }, out: null },
  ])("$name", ({ task, out }) => expect(taskOccurrence(task)).toBe(out));

  it.each([
    { name: "started", occurrence: "2026-02-18T11:59:00Z", done: false, out: true },
    { name: "starting now", occurrence: "2026-02-18T12:00:00Z", done: false, out: true },
    { name: "later today", occurrence: "2026-02-18T15:00:00Z", done: false, out: false },
    { name: "later but done", occurrence: "2026-02-20T15:00:00Z", done: true, out: true },
    { name: "no occurrence", occurrence: null, done: true, out: false },
  ])("can rate: $name", ({ occurrence, done, out }) => expect(canRate(occurrence, now, done)).toBe(out));

  it("finds the rating of this occurrence only", () => {
    const ratings = [
      { taskId: "t", eventId: null, occurrence: "2026-02-17T08:00:00.000Z", rating: "draining" as const },
      { taskId: null, eventId: "e", occurrence: "2026-02-18T09:00:00.000Z", rating: "energizing" as const },
    ];
    expect(ratingFor(ratings, { taskId: "t" }, "2026-02-17T08:00:00Z")).toBe("draining");
    expect(ratingFor(ratings, { taskId: "t" }, "2026-02-18T08:00:00Z")).toBeNull();
    expect(ratingFor(ratings, { eventId: "e" }, "2026-02-18T09:00:00.000Z")).toBe("energizing");
    expect(ratingFor(ratings, { taskId: "e" }, "2026-02-18T09:00:00.000Z")).toBeNull();
  });
});

describe("energyProfile", () => {
  it.each([
    { name: "all one way leans that way", facts: [fact("Admin", "draining", "2026-02-17T09:00:00Z"), fact("Admin", "draining", "2026-02-10T09:00:00Z")], out: { name: "Admin (task)", lean: "draining", ratings: 2 } },
    { name: "an even split is mixed", facts: [fact("Admin", "draining", "2026-02-17T09:00:00Z"), fact("Admin", "energizing", "2026-02-17T10:00:00Z")], out: { name: "Admin (task)", lean: "mixed", ratings: 2 } },
    // One recent energizing outweighs two draining from three months back (weights 1 vs 2 × 1/8).
    { name: "recent ratings count most", facts: [fact("Admin", "energizing", "2026-02-18T09:00:00Z"), fact("Admin", "draining", "2025-11-20T09:00:00Z"), fact("Admin", "draining", "2025-11-20T10:00:00Z")], out: { name: "Admin (task)", lean: "energizing", ratings: 3 } },
    { name: "events are named as events", facts: [fact("Weekly sync", "draining", "2026-02-17T09:00:00Z", { kind: "event" })], out: { name: "Weekly sync (event)", lean: "draining", ratings: 1 } },
  ])("$name", ({ facts, out }) => expect(energyProfile(facts, now, "UTC").work).toEqual([out]));

  it("groups by project and by part of day (timed occurrences only)", () => {
    const profile = energyProfile([
      fact("Write", "energizing", "2026-02-17T08:00:00Z", { project: "Book" }),
      fact("Edit", "energizing", "2026-02-16T09:00:00Z", { project: "Book" }),
      fact("Invoices", "draining", "2026-02-16T15:00:00Z"),
      fact("Offsite", "energizing", "2026-02-16T00:00:00Z", { kind: "event", allDay: true }),
      fact("Taxes", "draining", "2026-02-15T00:00:00Z"),
    ], now, "UTC");
    expect(profile.projects).toEqual([{ name: "Book", lean: "energizing", ratings: 2 }]);
    expect(profile.partsOfDay).toEqual([{ name: "morning", lean: "energizing", ratings: 2 }, { name: "afternoon", lean: "draining", ratings: 1 }]);
  });

  it("reads parts of day on the user's clock", () => {
    expect(energyProfile([fact("Run", "energizing", "2026-02-17T06:00:00Z")], now, "America/New_York").partsOfDay).toEqual([{ name: "morning", lean: "energizing", ratings: 1 }]);
    expect(energyProfile([fact("Run", "energizing", "2026-02-17T06:00:00Z")], now, "Asia/Tokyo").partsOfDay).toEqual([{ name: "afternoon", lean: "energizing", ratings: 1 }]);
  });
});

describe("withEnergy", () => {
  const sys = (content: string): CoachMessage => ({ role: "system", content });
  const user = (content: string): CoachMessage => ({ role: "user", content });

  it("leaves the messages alone without ratings", () => {
    const messages = [sys("a"), user("u")];
    expect(withEnergy(messages, energyProfile([], now, "UTC"))).toBe(messages);
  });

  it("adds one system note after the leading system messages", () => {
    const out = withEnergy([sys("a"), sys("facts"), user("u")], energyProfile([fact("Admin", "draining", "2026-02-17T15:00:00Z", { project: "Ops" })], now, "UTC"));
    expect(out.map(message => message.role)).toEqual(["system", "system", "system", "user"]);
    expect(out[2]!.content).toContain("draining work earlier in the day");
    expect(out[2]!.content).toContain("- Admin (task): draining (1 rating)");
    expect(out[2]!.content).toContain("- Ops: draining (1 rating)");
    expect(out[2]!.content).toContain("- afternoon: draining (1 rating)");
  });
});
