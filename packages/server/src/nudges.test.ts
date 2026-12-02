import { describe, expect, it } from "vitest";
import type { DayContext, DraftTask } from "./drafts";
import { idleDay, inQuietHours, nextNudgeAt, pickNudges, primaryTimePlanned, ritualsReady, type NudgeDto, type NudgeSettingsDto } from "./nudges";
import { defaultRitualSettings, type RunStatus } from "./ritual-dto";

describe("inQuietHours", () => {
  it.each([
    { time: "23:00", start: "22:00", end: "07:00", out: true },
    { time: "06:59", start: "22:00", end: "07:00", out: true },
    { time: "07:00", start: "22:00", end: "07:00", out: false },
    { time: "21:59", start: "22:00", end: "07:00", out: false },
    { time: "13:00", start: "12:00", end: "14:00", out: true },
    { time: "14:00", start: "12:00", end: "14:00", out: false },
    { time: "03:00", start: "08:00", end: "08:00", out: false },
  ])("$time in $start–$end: $out", ({ time, start, end, out }) => expect(inQuietHours(time, { quietStart: start, quietEnd: end })).toBe(out));
});

describe("pickNudges", () => {
  const nudge = (key: string): NudgeDto => ({ key, kind: "missedTask", title: key, body: "", goalId: null, taskId: null });
  it.each([
    { name: "up to two", sent: [], today: 0, out: ["a", "b"] },
    { name: "skips sent ones", sent: ["a"], today: 1, out: ["b"] },
    { name: "none past the cap", sent: [], today: 2, out: [] },
  ])("$name", ({ sent, today, out }) => expect(pickNudges(["a", "b", "c"].map(nudge), new Set(sent), today).map(item => item.key)).toEqual(out));
});

describe("primaryTimePlanned", () => {
  const links = { projects: [{ goalId: "fit", projectId: "gym" }], tasks: [{ goalId: "fit", taskId: "run" }, { goalId: "side", taskId: "sketch" }] };
  const from = new Date("2026-02-22T00:00:00Z"), to = new Date("2026-02-23T00:00:00Z");
  const task = (id: string, dueDate: string | null, projectId: string | null = null) => ({ id, projectId, dueDate });
  it.each([
    { name: "a timed primary-goal task today", tasks: [task("run", "2026-02-22T08:00:00.000Z")], out: true },
    { name: "through its project", tasks: [task("lift", "2026-02-22T17:00:00.000Z", "gym")], out: true },
    { name: "no time of day", tasks: [task("run", "2026-02-22T00:00:00.000Z")], out: false },
    { name: "another day", tasks: [task("run", "2026-02-23T08:00:00.000Z")], out: false },
    { name: "a secondary goal's", tasks: [task("sketch", "2026-02-22T08:00:00.000Z")], out: false },
    { name: "undated", tasks: [task("run", null)], out: false },
  ])("$name: $out", ({ tasks, out }) => expect(primaryTimePlanned({ tasks, goalIds: ["fit"], links, from, to, zone: "UTC" })).toBe(out));
});

describe("nextNudgeAt", () => {
  const off = { statusDrop: false, missedTask: false, missedCheckIn: false, quietStart: "22:00", quietEnd: "07:00" };
  const on = { ...off, statusDrop: true, missedTask: true, missedCheckIn: true };
  const running = { startDate: "2026-02-02", lengthDays: 84 };
  const task = (id: string, start: string, end: string | null = null): DraftTask =>
    ({ id, title: id, status: "todo", projectId: null, parentId: null, dueDate: new Date(start), dueDateEnd: end ? new Date(end) : null, updatedAt: new Date(0) });
  const context = (...tasks: DraftTask[]): DayContext =>
    ({ tasks, goals: [{ goalId: "fit", title: "Fit", tier: "primary" }], links: { projects: [], tasks: tasks.map(item => ({ goalId: "fit", taskId: item.id })) }, fixedTaskIds: [] });
  const noCheckIn = { enabled: false, time: "09:00" };
  it.each<{ name: string; now: string; out: string | null; zone?: string; nudges?: NudgeSettingsDto; checkIn?: { enabled: boolean; time: string }; status?: RunStatus | null; season?: { startDate: string; lengthDays: number } | null; context?: DayContext | null }>([
    { name: "every trigger off", now: "2026-02-22T08:00:00Z", nudges: off, out: null },
    { name: "Check-in off and no season", now: "2026-02-22T08:00:00Z", checkIn: noCheckIn, season: null, out: null },
    { name: "Check-in after midnight never fires", now: "2026-02-22T08:00:00Z", checkIn: { enabled: true, time: "23:00" }, season: null, out: null },
    { name: "today's Check-in, two hours after its time", now: "2026-02-22T08:00:00Z", season: null, out: "2026-02-22T11:00:00.000Z" },
    { name: "tomorrow's once today's is done", now: "2026-02-22T08:00:00Z", status: "completed", season: null, out: "2026-02-23T11:00:00.000Z" },
    { name: "tomorrow's once today's grace passed", now: "2026-02-22T12:00:00Z", season: null, out: "2026-02-23T11:00:00.000Z" },
    { name: "a primary-goal task's end still ahead", now: "2026-02-22T13:00:00Z", context: context(task("run", "2026-02-22T14:00:00Z", "2026-02-22T15:00:00Z")), out: "2026-02-22T15:00:00.000Z" },
    { name: "an ended task is behind; one without an end runs 30 minutes", now: "2026-02-22T13:00:00Z", checkIn: noCheckIn, context: context(task("a", "2026-02-22T12:00:00Z"), task("b", "2026-02-22T13:10:00Z")), out: "2026-02-22T13:40:00.000Z" },
    { name: "an ended season: only the Check-in", now: "2026-02-22T08:00:00Z", season: { startDate: "2025-10-01", lengthDays: 84 }, context: context(task("run", "2026-02-22T09:00:00Z", "2026-02-22T10:00:00Z")), out: "2026-02-22T11:00:00.000Z" },
    { name: "status drops: the next day start, out of quiet hours", now: "2026-02-22T13:00:00Z", checkIn: noCheckIn, out: "2026-02-23T07:00:00.000Z" },
    { name: "without quiet hours, midnight", now: "2026-02-22T13:00:00Z", checkIn: noCheckIn, nudges: { ...on, quietStart: "00:00", quietEnd: "00:00" }, out: "2026-02-23T00:00:00.000Z" },
    { name: "a task ending in quiet hours waits for their end", now: "2026-02-22T13:00:00Z", checkIn: noCheckIn, nudges: { ...on, quietStart: "14:00", quietEnd: "16:00" }, context: context(task("run", "2026-02-22T14:00:00Z", "2026-02-22T14:30:00Z")), out: "2026-02-22T16:00:00.000Z" },
    { name: "on the user's clock (New York)", now: "2026-02-22T12:00:00Z", zone: "America/New_York", season: null, out: "2026-02-22T16:00:00.000Z" },
    { name: "past spring-forward: summer time's offset (Zurich)", now: "2026-03-28T23:30:00Z", zone: "Europe/Zurich", season: null, out: "2026-03-29T09:00:00.000Z" },
    { name: "past fall-back: standard time's offset (New York)", now: "2026-10-31T23:00:00Z", zone: "America/New_York", checkIn: noCheckIn, season: { startDate: "2026-10-01", lengthDays: 84 }, out: "2026-11-01T12:00:00.000Z" },
    { name: "a quiet end the jump skips lands an hour on (02:30 → 03:30)", now: "2026-03-28T20:00:00Z", zone: "Europe/Zurich", checkIn: noCheckIn, nudges: { ...on, quietEnd: "02:30" }, season: { startDate: "2026-03-01", lengthDays: 84 }, out: "2026-03-29T01:30:00.000Z" },
  ])("$name", row => {
    const next = nextNudgeAt({
      nudges: row.nudges ?? on, checkIn: row.checkIn ?? { enabled: true, time: "09:00" }, checkInStatus: row.status ?? null,
      season: row.season === undefined ? running : row.season, context: row.context ?? null, now: new Date(row.now), zone: row.zone ?? "UTC",
    });
    expect(next?.toISOString() ?? null).toBe(row.out);
  });
});

describe("work reminder and ritual triggers", () => {
  const offNudges = { statusDrop: false, missedTask: false, missedCheckIn: false, quietStart: "22:00", quietEnd: "07:00" };
  const base = { nudges: offNudges, checkIn: { enabled: false, time: "09:00" }, checkInStatus: null, season: null, context: null, zone: "UTC" };
  const next = (now: string, extra: Partial<Parameters<typeof nextNudgeAt>[0]>) => nextNudgeAt({ ...base, now: new Date(now), ...extra })?.toISOString() ?? null;
  const rituals = {
    ...defaultRitualSettings, notify: true,
    checkIn: { enabled: true, time: "08:00" }, eveningReview: { enabled: true, time: "20:00" }, weeklyReview: { enabled: true, day: 0, time: "17:00" },
  };

  it("wakes for the work reminder today, else tomorrow, out of quiet hours", () => {
    expect(next("2026-02-22T10:00:00Z", { workReminder: { enabled: true, time: "14:00" } })).toBe("2026-02-22T14:00:00.000Z");
    expect(next("2026-02-22T14:00:00Z", { workReminder: { enabled: true, time: "14:00" } })).toBe("2026-02-23T14:00:00.000Z");
    expect(next("2026-02-22T10:00:00Z", { workReminder: { enabled: false, time: "14:00" } })).toBeNull();
    expect(next("2026-02-22T10:00:00Z", { workReminder: { enabled: true, time: "23:00" } })).toBe("2026-02-23T07:00:00.000Z");
  });

  it("wakes for each ritual's next time, the Weekly review on its day, ignoring quiet hours", () => {
    // Sun 22 Feb: Weekly review at 17:00 today, before the 20:00 Evening review.
    expect(next("2026-02-22T10:00:00Z", { rituals })).toBe("2026-02-22T17:00:00.000Z");
    expect(next("2026-02-22T20:00:00Z", { rituals })).toBe("2026-02-23T08:00:00.000Z");
    expect(next("2026-02-22T20:00:00Z", { rituals: { ...rituals, checkIn: { enabled: true, time: "06:00" } } })).toBe("2026-02-23T06:00:00.000Z");
    expect(next("2026-02-23T09:00:00Z", { rituals: { ...rituals, eveningReview: { enabled: false, time: "20:00" }, checkIn: { enabled: false, time: "08:00" } } })).toBe("2026-03-01T17:00:00.000Z");
    expect(next("2026-02-22T10:00:00Z", { rituals: { ...rituals, notify: false } })).toBeNull();
    expect(next("2026-02-22T10:00:00Z", { rituals: null })).toBeNull();
  });

  it("idleDay fires from its time unless a task was completed", () => {
    const workReminder = { enabled: true, time: "14:00" };
    expect(idleDay({ workReminder, completedToday: false, today: "2026-02-22", time: "13:59" })).toEqual([]);
    expect(idleDay({ workReminder, completedToday: true, today: "2026-02-22", time: "14:00" })).toEqual([]);
    expect(idleDay({ workReminder, completedToday: false, today: "2026-02-22", time: "14:00" }).map(nudge => nudge.key)).toEqual(["idle:2026-02-22"]);
  });

  it("ritualsReady names each ready ritual once per period", () => {
    const state = { settings: rituals, checkIn: { period: "2026-02-21", status: null }, eveningReview: { period: "2026-02-22", status: "skipped" as const }, weeklyReview: { period: "2026-02-16", status: null } };
    expect(ritualsReady(state, "17:00", 0).map(({ key, ritual }) => [key, ritual])).toEqual([["ready:checkIn:2026-02-21", "checkIn"], ["ready:weeklyReview:2026-02-16", "weeklyReview"]]);
  });
});
