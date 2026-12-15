import { describe, expect, it } from "vitest";
import { addDays, checkInDay, eveningDay, rekeyEnergy, goalGuess, checkInPeriod, defaultRitualSettings, mondayOf, readyRituals, ritualRunInput, weeklyReviewPeriod, type RitualsDto, type RunStatus } from "./ritual-dto";

describe("ritual days", () => {
  it.each([
    ["2026-03-10", -1, "2026-03-09"], ["2026-03-01", -1, "2026-02-28"], ["2028-03-01", -1, "2028-02-29"],
    ["2026-12-31", 1, "2027-01-01"], ["2026-03-29", 1, "2026-03-30"],
  ])("%s %+d days is %s", (day, days, expected) => expect(addDays(day, days)).toBe(expected));

  it.each([
    ["2026-03-10", false, "2026-03-10"], ["2026-03-10", true, "2026-03-11"],
  ])("the Check-in on %s (done today: %s) sits on %s", (today, done, expected) => expect(checkInDay(today, done)).toBe(expected));

  it("reflects on yesterday", () => expect(checkInPeriod("2026-01-01")).toBe("2025-12-31"));

  it("trims context and turns an empty one into null", () => {
    const run = ritualRunInput.parse({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [{ goalId: "g", rating: "solid", context: "   " }] });
    expect(run.ratings[0]!.context).toBeNull();
  });
});

describe("weekly review week", () => {
  // 2026-03-09 is a Monday.
  it.each([
    ["2026-03-15", "2026-03-09"], ["2026-03-12", "2026-03-09"], ["2026-03-11", "2026-03-02"],
    ["2026-03-16", "2026-03-09"], ["2026-03-09", "2026-03-02"], ["2026-01-01", "2025-12-29"],
  ])("a review on %s reviews the week of %s", (today, expected) => expect(weeklyReviewPeriod(today)).toBe(expected));

  it.each([["2026-03-09", "2026-03-09"], ["2026-03-15", "2026-03-09"], ["2026-03-10", "2026-03-09"]])("%s is in the week of %s", (day, monday) => expect(mondayOf(day)).toBe(monday));
});

describe("ritual-ready notifications (ticket 14b)", () => {
  const on = { ...defaultRitualSettings, checkIn: { enabled: true, time: "09:00" }, eveningReview: { enabled: true, time: "20:00" }, weeklyReview: { enabled: true, day: 0, time: "17:00" } };
  const state = (settings = on, status: RunStatus | null = null): Pick<RitualsDto, "settings" | "checkIn" | "eveningReview" | "weeklyReview"> => ({
    settings, checkIn: { period: "2026-03-14", status, taskId: null }, eveningReview: { period: "2026-03-15", status, taskId: null }, weeklyReview: { period: "2026-03-09", status },
  });
  // 2026-03-15 is a Sunday (weekday 0); Monday is 1.
  it.each([
    ["before every time", state(), "08:59", 0, []],
    ["the Check-in at its time", state(), "09:00", 0, ["checkIn:2026-03-14"]],
    ["the Weekly review on its day", state(), "17:30", 0, ["checkIn:2026-03-14", "weeklyReview:2026-03-09"]],
    ["not the Weekly review on another day", state(), "17:30", 1, ["checkIn:2026-03-14"]],
    ["the Evening review in the evening", state(), "21:00", 1, ["checkIn:2026-03-14", "eveningReview:2026-03-15"]],
    ["nothing done or skipped", state(on, "completed"), "23:00", 0, []],
    ["nothing skipped either", state(on, "skipped"), "23:00", 0, []],
    ["nothing while notifications are off", state({ ...on, notify: false }), "23:00", 0, []],
    ["nothing while a ritual is off", state(defaultRitualSettings), "23:00", 0, []],
  ] as const)("%s", (_, rituals, time, weekday, expected) =>
    expect(readyRituals(rituals, time, weekday).map(item => `${item.kind}:${item.period}`)).toEqual(expected));
});

describe("goalGuess (Evening review redesign)", () => {
  it.each([
    [{ completed: 0, scheduledMinutes: 0, keptMinutes: 0 }, "not_relevant"],
    [{ completed: 0, scheduledMinutes: 60, keptMinutes: 0 }, "little"],
    [{ completed: 1, scheduledMinutes: 0, keptMinutes: 0 }, "mixed"],
    [{ completed: 1, scheduledMinutes: 60, keptMinutes: 60 }, "solid"],
    [{ completed: 2, scheduledMinutes: 0, keptMinutes: 0 }, "solid"],
    [{ completed: 1, scheduledMinutes: 150, keptMinutes: 120 }, "massive"],
    [{ completed: 3, scheduledMinutes: 0, keptMinutes: 0 }, "massive"],
  ] as const)("%o → %s", (summary, rating) => {
    expect(goalGuess(summary)).toBe(rating);
  });
});


describe("eveningDay (the Evening review's energy list)", () => {
  const from = new Date("2026-12-14T00:00:00Z"), to = new Date("2026-12-15T00:00:00Z"), now = new Date("2026-12-14T20:00:00Z");
  const at = (time: string) => new Date(`2026-12-14T${time}:00Z`);
  const taxes = { id: "task-taxes", title: "Taxes 2026", projectId: null, dueDate: at("15:00"), dueDateEnd: at("15:30"), completedAt: at("15:40") };
  const event = (id: string, start: string, end: string, taskId: string | null = null) => ({ id, title: id, start: at(start), end: at(end), taskId });

  it("shows a task once, never its own calendar echo", () => {
    const day = eveningDay({ done: [taxes], events: [event("echo-taxes", "15:00", "15:30", "task-taxes"), event("lunch", "12:00", "13:00")], checkIn: null, from, to, now });
    expect(day.map(item => `${item.kind}:${item.id}`)).toEqual(["event:lunch", "task:task-taxes"]);
  });

  it("drops echoes of open tasks and events that have not ended yet", () => {
    const day = eveningDay({ done: [], events: [event("echo-open", "14:00", "14:30", "task-open"), event("running", "19:30", "20:30"), event("later", "21:00", "21:15"), event("ended", "19:00", "20:00")], checkIn: null, from, to, now });
    expect(day.map(item => item.id)).toEqual(["ended"]);
  });

  it("shows the Check-in only when today's run was completed; the Evening review never", () => {
    const events = [event("echo-check-in", "07:00", "07:15", "task-check-in"), event("echo-evening", "19:00", "19:15", "task-evening")];
    expect(eveningDay({ done: [], events, checkIn: null, from, to, now })).toEqual([]);
    expect(eveningDay({ done: [], events, checkIn: { taskId: "task-check-in", at: at("07:10") }, from, to, now }))
      .toEqual([{ kind: "task", id: "task-check-in", title: "Check-in", projectId: null, start: "2026-12-14T07:10:00.000Z", end: null }]);
  });

  it("moves a rating saved on an echo to its task; the task's own rating wins", () => {
    const events = [event("echo-taxes", "15:00", "15:30", "task-taxes"), event("echo-sell", "16:55", "17:15", "task-sell"), event("lunch", "12:00", "13:00")];
    expect(rekeyEnergy([
      { kind: "event", id: "echo-taxes", title: "Taxes", rating: "draining" },
      { kind: "task", id: "task-taxes", title: "Taxes", rating: "energizing" },
      { kind: "event", id: "echo-sell", title: "Sell", rating: "energizing" },
      { kind: "event", id: "lunch", title: "Lunch", rating: "energizing" },
    ], events)).toEqual([
      { kind: "task", id: "task-taxes", title: "Taxes", rating: "energizing" },
      { kind: "task", id: "task-sell", title: "Sell", rating: "energizing" },
      { kind: "event", id: "lunch", title: "Lunch", rating: "energizing" },
    ]);
  });
});
