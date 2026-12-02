import { describe, expect, it } from "vitest";
import { BADGES, deriveProgress, levelFloor, levelFor, weekOf, type ProgressEvent } from "./progress";

const zone = "Europe/Zurich";
// 2026-12-02 is a Wednesday; noon in Zurich.
const now = new Date("2026-12-02T11:00:00Z");
const task = (iso: string): ProgressEvent => ({ kind: "task", detail: null, at: new Date(iso) });
const badge = (dto: ReturnType<typeof deriveProgress>, id: string) => dto.badges.find(b => b.id === id)!;

describe("levels", () => {
  it("starts at Seed and grows along 25n(n-1)", () => {
    expect(levelFor(0)).toMatchObject({ level: 1, name: "Seed", floor: 0, next: 60 });
    expect(levelFor(59).level).toBe(1);
    expect(levelFor(60)).toMatchObject({ level: 2, floor: 60, next: 180 });
    expect(levelFor(levelFloor(10))).toMatchObject({ level: 10, name: "Sapling" });
    expect(levelFor(levelFloor(60) - 1)).toMatchObject({ level: 59, name: "Mossy bonsai" });
    expect(levelFor(levelFloor(60)).name).toBe("Elder bonsai");
  });
});

describe("gentle streak", () => {
  it("counts consecutive active days and keeps it while today is still open", () => {
    const dto = deriveProgress([task("2026-11-29T10:00:00Z"), task("2026-11-30T10:00:00Z"), task("2026-12-01T10:00:00Z")], zone, now);
    expect(dto.streak).toMatchObject({ current: 3, longest: 3, today: false, restLeft: true });
    expect(dto.streak.week.map(d => d.state)).toEqual(["done", "done", "open", "ahead", "ahead", "ahead", "ahead"]);
  });

  it("forgives one missed day per week, not two", () => {
    // Mon 30 active, Tue 1 missed (rest), Wed 2 active → 2 days, rest used.
    const one = deriveProgress([task("2026-11-30T10:00:00Z"), task("2026-12-02T10:00:00Z")], zone, now);
    expect(one.streak).toMatchObject({ current: 2, restLeft: false, today: true });
    expect(one.streak.week[1].state).toBe("rest");
    // Thu 26 active, Fri 27 + Sat 28 missed (same week) → reset; Sun 29 onwards counts again.
    const two = deriveProgress([task("2026-11-26T10:00:00Z"), task("2026-11-29T10:00:00Z"), task("2026-11-30T10:00:00Z")], zone, now);
    expect(two.streak.current).toBe(2);
  });

  it("uses the user's day, not UTC", () => {
    // 23:30 UTC on Nov 30 is Dec 1 in Zurich.
    const dto = deriveProgress([task("2026-11-30T23:30:00Z")], zone, now);
    expect(dto.streak.week[1]).toEqual({ day: "2026-12-01", state: "done" });
  });
});

describe("badges", () => {
  it("earns First step at the first completion with its time", () => {
    const dto = deriveProgress([task("2026-12-01T10:00:00Z")], zone, now);
    expect(badge(dto, "first-step").earnedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(badge(dto, "ten-down")).toMatchObject({ earnedAt: null, value: 1, target: 10 });
  });

  it("knows early birds and night owls in local time", () => {
    const dto = deriveProgress([task("2026-12-01T05:00:00Z"), task("2026-12-01T22:30:00Z")], zone, now); // 06:00 and 23:30 local
    expect(badge(dto, "early-bird").earnedAt).not.toBeNull();
    expect(badge(dto, "night-owl").earnedAt).not.toBeNull();
  });

  it("counts a comeback after a week away", () => {
    const dto = deriveProgress([task("2026-11-20T10:00:00Z"), task("2026-12-01T10:00:00Z")], zone, now);
    expect(badge(dto, "welcome-back").earnedAt).not.toBeNull();
  });

  it("has unique ids and one entry per badge in the DTO", () => {
    expect(new Set(BADGES.map(b => b.id)).size).toBe(BADGES.length);
    expect(deriveProgress([], zone, now).badges).toHaveLength(BADGES.length);
  });

  it("weeks start on Monday", () => {
    expect(weekOf("2026-12-06")).toBe("2026-11-30");
    expect(weekOf("2026-11-30")).toBe("2026-11-30");
  });
});
