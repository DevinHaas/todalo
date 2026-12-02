import { beforeEach, describe, expect, it } from "vitest";
import { defaultRitualSettings, defaultWorkReminder, type DayItem, type EveningReviewDto, type RitualKind, type RitualRunDto, type RitualSettingsDto, type RitualsDto, type RunStatus, type SeasonReviewDto, type WeeklyReviewDto } from "@todalo/server/ritual-dto";
import type { WeekTask } from "@todalo/server/weekly-review";
import type { DailyRitual, StoredRitualSettings } from "@todalo/server/rituals";
import { createRitualRoutes } from "./ritual-routes";

const goals = [
  { id: "alice-fit", userId: "alice", archived: false },
  { id: "alice-v2", userId: "alice", archived: false },
  { id: "alice-old", userId: "alice", archived: true },
  { id: "bob-read", userId: "bob", archived: false },
];
let settings: Map<string, StoredRitualSettings>;
let runs: (RitualRunDto & { userId: string })[];
let taskStarts: Map<string, Date | null>;
let clock: Date;
// Ticket 13: the current season's goals per user, goal links and the users' tasks.
const seasonGoals: Record<string, string[]> = { alice: ["alice-fit", "alice-v2"], bob: ["bob-read"] };
const links = { projects: [{ goalId: "alice-v2", projectId: "p-v2" }], tasks: [{ goalId: "alice-fit", taskId: "run" }, { goalId: "bob-read", taskId: "bob-book" }] };
let weekTasks: (WeekTask & { userId: string })[];
// Ticket 14: the users' current seasons (Alice's runs 5 Jan to 29 Mar 2026; Bob has none).
let currentSeasons: Record<string, { id: string; startDate: string; lengthDays: number } | undefined>;
// Evening review redesign: each user's finished tasks and events (any day; the fake filters by range).
let dayItems: (DayItem & { userId: string })[];
beforeEach(() => {
  dayItems = [];
  currentSeasons = { alice: { id: "alice-s1", startDate: "2026-01-05", lengthDays: 84 } };
  weekTasks = [];
  settings = new Map();
  runs = [];
  taskStarts = new Map();
  clock = new Date("2026-03-10T07:00:00Z");
});

// In-memory mirror of packages/server/src/rituals.ts.
const settingsOf = (userId: string): StoredRitualSettings => settings.get(userId) ?? { settings: defaultRitualSettings, workReminder: defaultWorkReminder, taskIds: { checkIn: null, eveningReview: null } };
const app = createRitualRoutes({
  verify: async (headers) => headers.get("authorization")?.replace("Bearer ", "") ?? headers.get("cookie")?.replace("session=", "") ?? null,
  allowedOrigins: new Set(["http://localhost:5173"]),
  now: () => clock,
  settings: async (userId) => settingsOf(userId),
  // Like the real store: settings without nudges (an older app) keep the stored ones.
  save: async (userId, { workReminder, ...input }) => {
    const stored = settingsOf(userId);
    settings.set(userId, { settings: { ...input, nudges: input.nudges ?? stored.settings.nudges }, workReminder: workReminder ?? stored.workReminder, taskIds: stored.taskIds });
  },
  runStatus: async (userId, kind: RitualKind, period): Promise<RunStatus | null> => runs.find(run => run.userId === userId && run.kind === kind && run.period === period)?.status ?? null,
  record: async (userId, input) => {
    if (input.ratings.some(rating => !goals.some(goal => goal.id === rating.goalId && goal.userId === userId && !goal.archived))) return null;
    runs = runs.filter(run => !(run.userId === userId && run.kind === input.kind && run.period === input.period));
    const run = { id: `run-${runs.length + 1}`, ...input, ratings: input.ratings.map(rating => ({ ...rating, context: rating.context ?? null })) };
    runs.push({ ...run, userId });
    return run;
  },
  ritualTask: async (userId, kind) => {
    const id = settingsOf(userId).taskIds[kind];
    return id && taskStarts.has(id) ? { id, dueDate: taskStarts.get(id)! } : null;
  },
  placeRitualItem: async (userId, kind: DailyRitual, start) => {
    const current = settingsOf(userId);
    const known = current.taskIds[kind];
    if (!start) { if (known) taskStarts.delete(known); settings.set(userId, { ...current, taskIds: { ...current.taskIds, [kind]: null } }); return null; }
    const id = known && taskStarts.has(known) ? known : `task-${userId}-${kind}-${taskStarts.size + 1}`;
    taskStarts.set(id, start);
    settings.set(userId, { ...current, taskIds: { ...current.taskIds, [kind]: id } });
    return id;
  },
  weekInputs: async (userId, { from, to, firstDay, lastDay }) => {
    const within = (date: Date | null) => date !== null && date >= from && date < to;
    const review = runs.find(run => run.userId === userId && run.kind === "weeklyReview" && run.period === firstDay) ?? null;
    return {
      goalIds: seasonGoals[userId] ?? [], links,
      tasks: weekTasks.filter(task => task.userId === userId && (within(task.dueDate) || within(task.completedAt))),
      checkIns: runs.filter(run => run.userId === userId && (run.kind === "checkIn" || run.kind === "eveningReview") && run.status === "completed" && run.period >= firstDay && run.period <= lastDay)
        .flatMap(run => run.ratings.map(({ goalId, rating }) => ({ goalId, day: run.period, rating }))),
      review: review && { id: review.id, kind: review.kind, period: review.period, status: review.status, ratings: review.ratings, planning: review.planning },
    };
  },
  eveningInputs: async (userId, { from, to, day, now }) => {
    const run = runs.find(item => item.userId === userId && item.kind === "eveningReview" && item.period === day) ?? null;
    const earlier = runs.filter(item => item.userId === userId && item.kind === "eveningReview" && item.status === "completed" && item.period < day && item.reflection)
      .sort((a, b) => b.period.localeCompare(a.period))[0];
    return {
      review: run && { id: run.id, kind: run.kind, period: run.period, status: run.status, ratings: run.ratings, planning: run.planning, reflection: run.reflection ?? null },
      lastStop: earlier?.reflection?.stop.length ? { period: earlier.period, items: earlier.reflection.stop } : null,
      day: dayItems.filter(item => item.userId === userId && item.start !== null && new Date(item.start) >= from && new Date(item.start) < to && (item.kind === "task" || new Date(item.start) <= now))
        .map(({ userId: _, ...item }) => item),
    };
  },
  season: async (userId) => currentSeasons[userId] ?? null,
  seasonReviewInputs: async (userId) => {
    const season = currentSeasons[userId] ?? null;
    if (!season) return { season: null, goalIds: [], history: [], review: null };
    const last = new Date(Date.parse(`${season.startDate}T00:00:00Z`) + (season.lengthDays - 1) * 86_400_000).toISOString().slice(0, 10);
    const review = runs.find(run => run.userId === userId && run.kind === "seasonReview" && run.period === season.startDate) ?? null;
    return {
      season, goalIds: seasonGoals[userId] ?? [],
      history: runs.filter(run => run.userId === userId && run.kind !== "seasonReview" && run.status === "completed" && run.period >= season.startDate && run.period <= last)
        .flatMap(run => run.ratings.map(({ goalId, rating, context }) => ({ goalId, kind: run.kind as "checkIn" | "eveningReview" | "weeklyReview", period: run.period, rating, context }))),
      review: review && { id: review.id, kind: review.kind, period: review.period, status: review.status, ratings: review.ratings, planning: review.planning },
    };
  },
});

const call = (method: string, path: string, init: { user?: string; origin?: string; body?: unknown } = {}) => {
  const headers = new Headers();
  if (init.user) headers.set("authorization", `Bearer ${init.user}`);
  if (init.origin) headers.set("origin", init.origin);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  return app.handle(new Request(`http://localhost/api/v1${path}`, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }));
};
const zone = "Europe/Zurich";
const q = `?timeZone=${encodeURIComponent(zone)}`;
const read = async (user = "alice") => (await (await call("GET", `/rituals${q}`, { user })).json()) as RitualsDto;
const enable = (patch: Partial<RitualSettingsDto> = {}, user = "alice") =>
  call("PUT", `/rituals/settings${q}`, { user, body: { ...defaultRitualSettings, checkIn: { enabled: true, time: "09:00" }, ...patch } });
const record = (body: unknown, user = "alice") => call("POST", `/rituals/runs${q}`, { user, body });
const startOf = (taskId: string | null) => taskId ? taskStarts.get(taskId)?.toISOString() : undefined;

describe("ritual API", () => {
  it("rejects unauthenticated requests and writes from another origin", async () => {
    for (const [method, path, body] of [["GET", "/rituals"], ["PUT", "/rituals/settings", defaultRitualSettings], ["POST", "/rituals/runs", { kind: "checkIn", period: "2026-03-09", status: "skipped", ratings: [] }]] as const) {
      const response = await call(method, path, { origin: "http://localhost:5173", body });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
    const foreign = await call("PUT", "/rituals/settings", { origin: "https://evil.example", body: defaultRitualSettings });
    expect(foreign.status).toBe(403);
  });

  it("starts with every ritual off and nothing on the schedule", async () => {
    const response = await call("GET", `/rituals${q}`, { user: "alice" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ settings: defaultRitualSettings, checkIn: { period: "2026-03-09", status: null, taskId: null }, eveningReview: { period: "2026-03-10", status: null, taskId: null }, weeklyReview: { period: "2026-03-02", status: null }, seasonReview: { period: "2026-01-05", status: null, due: false }, workReminder: defaultWorkReminder });
    expect(((await (await call("GET", `/rituals${q}`, { user: "bob" })).json()) as RitualsDto).seasonReview).toEqual({ period: null, status: null, due: false });
    expect(taskStarts.size).toBe(0);
  });

  it("saves which rituals run and when, and refuses invalid times and days", async () => {
    const chosen = { checkIn: { enabled: true, time: "08:30" }, eveningReview: { enabled: true, time: "21:15" }, weeklyReview: { enabled: true, day: 0, time: "18:00" }, seasonReview: { enabled: true }, notify: false, nudges: defaultRitualSettings.nudges };
    expect((await (await call("PUT", `/rituals/settings${q}`, { user: "alice", body: chosen })).json() as any).settings).toEqual(chosen);
    expect((await read()).settings).toEqual(chosen);
    expect((await read("bob")).settings).toEqual(defaultRitualSettings);
    for (const bad of [{ ...chosen, checkIn: { enabled: true, time: "25:00" } }, { ...chosen, weeklyReview: { enabled: true, day: 7, time: "18:00" } }, { ...chosen, eveningReview: { enabled: true, time: "8pm" } }, { ...chosen, notify: "yes" }, { ...chosen, extra: 1 }]) {
      expect((await call("PUT", `/rituals/settings${q}`, { user: "alice", body: bad })).status).toBe(400);
    }
  });

  it("saves the accountability notification settings (ticket 27), optional for older apps", async () => {
    const nudges = { statusDrop: false, missedTask: true, missedCheckIn: false, quietStart: "21:30", quietEnd: "06:45" };
    const chosen = { ...defaultRitualSettings, nudges };
    expect((await (await call("PUT", `/rituals/settings${q}`, { user: "alice", body: chosen })).json() as any).settings.nudges).toEqual(nudges);
    const { nudges: _, ...older } = defaultRitualSettings;
    expect((await call("PUT", `/rituals/settings${q}`, { user: "alice", body: older })).status).toBe(200);
    for (const bad of [{ ...nudges, quietStart: "24:00" }, { ...nudges, missedTask: "yes" }, { ...nudges, extra: 1 }]) {
      expect((await call("PUT", `/rituals/settings${q}`, { user: "alice", body: { ...chosen, nudges: bad } })).status).toBe(400);
    }
  });

  it("saves the work reminder beside the settings; a save without it keeps the stored one", async () => {
    const workReminder = { enabled: false, time: "15:30" };
    const saved = await (await call("PUT", `/rituals/settings${q}`, { user: "alice", body: { ...defaultRitualSettings, workReminder } })).json() as RitualsDto;
    expect(saved.workReminder).toEqual(workReminder);
    // Shipped Mac builds reject unknown settings keys: it never sits inside `settings`.
    expect(saved.settings).toEqual(defaultRitualSettings);
    expect((await call("PUT", `/rituals/settings${q}`, { user: "alice", body: defaultRitualSettings })).status).toBe(200);
    expect((await read()).workReminder).toEqual(workReminder);
    expect((await call("PUT", `/rituals/settings${q}`, { user: "alice", body: { ...defaultRitualSettings, workReminder: { enabled: true, time: "2pm" } } })).status).toBe(400);
  });

  it("puts the Check-in on today's schedule at its time in the user's zone, and removes it when turned off", async () => {
    const { checkIn } = await (await enable()).json() as any;
    // 09:00 in Zurich (UTC+1 in March) on 2026-03-10.
    expect(startOf(checkIn.taskId)).toBe("2026-03-10T08:00:00.000Z");
    // Changing the time moves the same item.
    const moved = await (await enable({ checkIn: { enabled: true, time: "07:15" } })).json() as any;
    expect(moved.checkIn.taskId).toBe(checkIn.taskId);
    expect(startOf(checkIn.taskId)).toBe("2026-03-10T06:15:00.000Z");
    const off = await (await enable({ checkIn: { enabled: false, time: "07:15" } })).json() as any;
    expect(off.checkIn.taskId).toBeNull();
    expect(taskStarts.size).toBe(0);
  });

  it("records a Check-in's ratings for yesterday with optional context, then moves the item to tomorrow", async () => {
    await enable();
    const response = await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [
      { goalId: "alice-fit", rating: "massive", context: "  Ran 10k  " }, { goalId: "alice-v2", rating: "not_relevant" },
    ] });
    expect(response.status).toBe(201);
    const { run, rituals } = await response.json() as any;
    expect(run).toEqual({ id: "run-1", kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [
      { goalId: "alice-fit", rating: "massive", context: "Ran 10k" }, { goalId: "alice-v2", rating: "not_relevant", context: null },
    ], planning: null, reflection: null });
    expect(rituals.checkIn.status).toBe("completed");
    expect(startOf(rituals.checkIn.taskId)).toBe("2026-03-11T08:00:00.000Z");
    // Redoing the same day replaces the run instead of adding another.
    await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [{ goalId: "alice-fit", rating: "solid" }] });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.ratings).toEqual([{ goalId: "alice-fit", rating: "solid", context: null }]);
  });

  it("records the planning answer: 'No, I've got a clear idea' or help planning, both completing the Check-in", async () => {
    await enable();
    const clear = await (await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [{ goalId: "alice-fit", rating: "solid" }], planning: "clear" })).json() as any;
    expect(clear.run.planning).toBe("clear");
    expect(clear.rituals.checkIn.status).toBe("completed");
    expect(startOf(clear.rituals.checkIn.taskId)).toBe("2026-03-11T08:00:00.000Z");
    // Asking for help (planning by hand on today's schedule, no AI needed) completes it too; a redo replaces the answer.
    const help = await (await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [], planning: "help" })).json() as any;
    expect(help.run.planning).toBe("help");
    expect(help.rituals.checkIn.status).toBe("completed");
    expect(runs).toHaveLength(1);
    expect(runs[0]!.planning).toBe("help");
    // Unanswered is null; a skip carries no answer; anything else is refused.
    expect((await (await record({ kind: "checkIn", period: "2026-03-08", status: "completed", ratings: [] })).json() as any).run.planning).toBeNull();
    expect((await record({ kind: "checkIn", period: "2026-03-09", status: "skipped", ratings: [], planning: "clear" })).status).toBe(400);
    expect((await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [], planning: "maybe" })).status).toBe(400);
  });

  it("skipping is always possible, has no ratings and also moves the item on", async () => {
    await enable();
    const { rituals } = await (await record({ kind: "checkIn", period: "2026-03-09", status: "skipped", ratings: [] })).json() as any;
    expect(rituals.checkIn.status).toBe("skipped");
    expect(startOf(rituals.checkIn.taskId)).toBe("2026-03-11T08:00:00.000Z");
    expect((await record({ kind: "checkIn", period: "2026-03-09", status: "skipped", ratings: [{ goalId: "alice-fit", rating: "solid" }] })).status).toBe(400);
  });

  it("refuses ratings for foreign, archived or unknown goals and invalid ratings", async () => {
    for (const goalId of ["bob-read", "alice-old", "nope"]) {
      expect((await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [{ goalId, rating: "solid" }] })).status).toBe(404);
    }
    for (const ratings of [[{ goalId: "alice-fit", rating: "great" }], [{ goalId: "alice-fit", rating: "solid" }, { goalId: "alice-fit", rating: "mixed" }]]) {
      expect((await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings })).status).toBe(400);
    }
    expect((await record({ kind: "checkIn", period: "2026-02-30", status: "completed", ratings: [] })).status).toBe(400);
    expect(runs).toHaveLength(0);
  });

  it("brings a missed Check-in forward to today instead of leaving it overdue", async () => {
    await enable();
    // Two days later, nothing was done: the item is on today, not on the 10th.
    clock = new Date("2026-03-12T10:00:00Z");
    const { checkIn } = await read();
    expect(checkIn).toMatchObject({ period: "2026-03-11", status: null });
    expect(startOf(checkIn.taskId)).toBe("2026-03-12T08:00:00.000Z");
    // A Check-in moved later by hand stays put.
    taskStarts.set(checkIn.taskId!, new Date("2026-03-12T15:00:00Z"));
    await read();
    expect(startOf(checkIn.taskId)).toBe("2026-03-12T15:00:00.000Z");
  });

  it("re-creates the Check-in item when it was deleted while the ritual is on", async () => {
    const { checkIn } = await (await enable()).json() as any;
    taskStarts.delete(checkIn.taskId);
    const again = (await read()).checkIn.taskId;
    expect(again).not.toBeNull();
    expect(startOf(again)).toBe("2026-03-10T08:00:00.000Z");
  });

  it("records weekly and season reviews without touching the Check-in item", async () => {
    await enable();
    const before = startOf((await read()).checkIn.taskId);
    const { run } = await (await record({ kind: "weeklyReview", period: "2026-03-02", status: "completed", ratings: [{ goalId: "alice-fit", rating: "mixed" }] })).json() as any;
    expect(run).toMatchObject({ kind: "weeklyReview", period: "2026-03-02" });
    expect(startOf((await read()).checkIn.taskId)).toBe(before);
  });

  it("summarises each current-season goal's week: Check-in ratings, tasks completed, minutes scheduled and kept", async () => {
    // Sunday 2026-03-15 in Zurich: the review looks back on the week of Monday 9 March.
    clock = new Date("2026-03-15T16:00:00Z");
    const task = (id: string, patch: Partial<WeekTask>, userId = "alice") => weekTasks.push({ id, userId, projectId: null, status: "todo", dueDate: null, dueDateEnd: null, completedAt: null, ...patch });
    task("run", { status: "done", dueDate: new Date("2026-03-10T06:00:00Z"), dueDateEnd: new Date("2026-03-10T07:00:00Z"), completedAt: new Date("2026-03-10T07:00:00Z") });
    task("spec", { projectId: "p-v2", dueDate: new Date("2026-03-12T13:00:00Z"), dueDateEnd: new Date("2026-03-12T15:00:00Z") });
    task("ship", { projectId: "p-v2", status: "done", completedAt: new Date("2026-03-13T10:00:00Z") });
    // Last week's work and another user's linked task stay out.
    task("run-before", { projectId: "p-v2", status: "done", dueDate: new Date("2026-03-06T08:00:00Z"), completedAt: new Date("2026-03-06T09:00:00Z") });
    task("bob-book", { status: "done", dueDate: new Date("2026-03-10T08:00:00Z"), completedAt: new Date("2026-03-10T09:00:00Z") }, "bob");
    await record({ kind: "checkIn", period: "2026-03-10", status: "completed", ratings: [{ goalId: "alice-fit", rating: "massive" }] });
    await record({ kind: "checkIn", period: "2026-03-08", status: "completed", ratings: [{ goalId: "alice-fit", rating: "little" }] });

    const response = await call("GET", `/rituals/weekly-review${q}`, { user: "alice" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      period: "2026-03-09", nextWeek: "2026-03-16", status: null, ratings: [], planning: null,
      goals: [
        { goalId: "alice-fit", checkIns: [{ day: "2026-03-10", rating: "massive" }], completed: 1, scheduledMinutes: 60, keptMinutes: 60 },
        { goalId: "alice-v2", checkIns: [], completed: 1, scheduledMinutes: 120, keptMinutes: 0 },
      ],
    } satisfies WeeklyReviewDto);
    expect((await read()).weeklyReview).toEqual({ period: "2026-03-09", status: null });
    expect((await call("GET", `/rituals/weekly-review${q}`)).status).toBe(401);
  });

  it("rates the week per goal and records the next-week planning answer; a redo replaces it", async () => {
    clock = new Date("2026-03-15T16:00:00Z");
    const created = await record({ kind: "weeklyReview", period: "2026-03-09", status: "completed", ratings: [
      { goalId: "alice-fit", rating: "solid", context: "Three runs" }, { goalId: "alice-v2", rating: "little" },
    ], planning: "help" });
    expect(created.status).toBe(201);
    expect((await created.json() as any).rituals.weeklyReview).toEqual({ period: "2026-03-09", status: "completed" });
    const review = await (await call("GET", `/rituals/weekly-review${q}`, { user: "alice" })).json() as WeeklyReviewDto;
    expect(review).toMatchObject({ status: "completed", planning: "help", ratings: [{ goalId: "alice-fit", rating: "solid", context: "Three runs" }, { goalId: "alice-v2", rating: "little", context: null }] });
    await record({ kind: "weeklyReview", period: "2026-03-09", status: "completed", ratings: [{ goalId: "alice-fit", rating: "massive" }], planning: "clear" });
    expect(runs.filter(run => run.kind === "weeklyReview")).toHaveLength(1);
    expect(((await (await call("GET", `/rituals/weekly-review${q}`, { user: "alice" })).json()) as WeeklyReviewDto).planning).toBe("clear");
    // Bob sees neither; a week must start on its Monday; foreign goals are refused.
    expect(((await (await call("GET", `/rituals/weekly-review${q}`, { user: "bob" })).json()) as WeeklyReviewDto).status).toBeNull();
    expect((await record({ kind: "weeklyReview", period: "2026-03-10", status: "completed", ratings: [] })).status).toBe(400);
    expect((await record({ kind: "weeklyReview", period: "2026-03-09", status: "completed", ratings: [{ goalId: "bob-read", rating: "solid" }] })).status).toBe(404);
    // Skipping the week is allowed and shows as skipped.
    const skipped = await (await record({ kind: "weeklyReview", period: "2026-03-09", status: "skipped", ratings: [] })).json() as any;
    expect(skipped.rituals.weeklyReview.status).toBe("skipped");
  });

  it("offers the Season review from the season's last day on, and on demand before", async () => {
    clock = new Date("2026-03-28T12:00:00Z");
    expect((await read()).seasonReview).toEqual({ period: "2026-01-05", status: null, due: false });
    clock = new Date("2026-03-29T12:00:00Z");
    expect((await read()).seasonReview.due).toBe(true);
    clock = new Date("2026-04-02T12:00:00Z");
    expect((await read()).seasonReview.due).toBe(true);
  });

  it("looks back on each season goal with its Check-in and Weekly review ratings inside the season, oldest first", async () => {
    await record({ kind: "checkIn", period: "2026-02-10", status: "completed", ratings: [{ goalId: "alice-fit", rating: "solid", context: "Ran twice" }] });
    await record({ kind: "weeklyReview", period: "2026-01-12", status: "completed", ratings: [{ goalId: "alice-fit", rating: "mixed" }, { goalId: "alice-v2", rating: "massive" }] });
    // Before the season, skipped runs and other users' ratings stay out.
    await record({ kind: "checkIn", period: "2026-01-04", status: "completed", ratings: [{ goalId: "alice-fit", rating: "little" }] });
    await record({ kind: "checkIn", period: "2026-02-11", status: "skipped", ratings: [] });
    await record({ kind: "checkIn", period: "2026-02-10", status: "completed", ratings: [{ goalId: "bob-read", rating: "solid" }] }, "bob");

    const response = await call("GET", `/rituals/season-review${q}`, { user: "alice" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      seasonId: "alice-s1", period: "2026-01-05", status: null, ratings: [],
      goals: [
        { goalId: "alice-fit", history: [{ kind: "weeklyReview", period: "2026-01-12", rating: "mixed", context: null }, { kind: "checkIn", period: "2026-02-10", rating: "solid", context: "Ran twice" }] },
        { goalId: "alice-v2", history: [{ kind: "weeklyReview", period: "2026-01-12", rating: "massive", context: null }] },
      ],
    } satisfies SeasonReviewDto);
    expect(await (await call("GET", `/rituals/season-review${q}`, { user: "bob" })).json()).toEqual({ seasonId: null, period: null, status: null, ratings: [], goals: [] });
    expect((await call("GET", `/rituals/season-review${q}`)).status).toBe(401);
  });

  it("records the season's own ratings as its Season review; a redo replaces it and a skip shows as skipped", async () => {
    clock = new Date("2026-03-30T12:00:00Z");
    const created = await record({ kind: "seasonReview", period: "2026-01-05", status: "completed", ratings: [{ goalId: "alice-fit", rating: "solid", context: "Kept it up" }] });
    expect(created.status).toBe(201);
    expect((await created.json() as any).rituals.seasonReview).toEqual({ period: "2026-01-05", status: "completed", due: true });
    expect(await (await call("GET", `/rituals/season-review${q}`, { user: "alice" })).json()).toMatchObject({ status: "completed", ratings: [{ goalId: "alice-fit", rating: "solid", context: "Kept it up" }] });
    expect((await record({ kind: "seasonReview", period: "2026-01-05", status: "completed", ratings: [{ goalId: "bob-read", rating: "solid" }] })).status).toBe(404);
    const skipped = await (await record({ kind: "seasonReview", period: "2026-01-05", status: "skipped", ratings: [] })).json() as any;
    expect(skipped.rituals.seasonReview.status).toBe("skipped");
    expect(runs.filter(run => run.kind === "seasonReview")).toHaveLength(1);
    // Once the next season starts (the review ended this one), the review is the next season's and not yet due.
    currentSeasons.alice = { id: "alice-s2", startDate: "2026-03-30", lengthDays: 28 };
    expect((await read()).seasonReview).toEqual({ period: "2026-03-30", status: null, due: false });
  });

  // Ticket 14b: the Check-in plans today (no ratings); the Evening review rates today.
  it("puts the Evening review on today's schedule at its own time, and moves it to tomorrow once done", async () => {
    const enabled = await (await enable({ eveningReview: { enabled: true, time: "20:00" } })).json() as RitualsDto;
    expect(enabled.eveningReview).toMatchObject({ period: "2026-03-10", status: null });
    // 20:00 in Zurich is 19:00 UTC; the Check-in keeps its own item.
    expect(startOf(enabled.eveningReview.taskId)).toBe("2026-03-10T19:00:00.000Z");
    expect(enabled.eveningReview.taskId).not.toBe(enabled.checkIn.taskId);
    const response = await record({ kind: "eveningReview", period: "2026-03-10", status: "completed", ratings: [{ goalId: "alice-fit", rating: "solid", context: "Ran 5k" }] });
    expect(response.status).toBe(201);
    const { run, rituals } = await response.json() as { run: RitualRunDto; rituals: RitualsDto };
    expect(run).toMatchObject({ kind: "eveningReview", period: "2026-03-10", ratings: [{ goalId: "alice-fit", rating: "solid", context: "Ran 5k" }] });
    expect(rituals.eveningReview.status).toBe("completed");
    expect(startOf(rituals.eveningReview.taskId)).toBe("2026-03-11T19:00:00.000Z");
    // The Check-in item did not move.
    expect(startOf(rituals.checkIn.taskId)).toBe("2026-03-10T08:00:00.000Z");
    // Turning it off removes only its own item.
    const off = await (await enable({ eveningReview: { enabled: false, time: "20:00" } })).json() as RitualsDto;
    expect(off.eveningReview.taskId).toBeNull();
    expect(startOf(off.checkIn.taskId)).toBe("2026-03-10T08:00:00.000Z");
    expect(taskStarts.size).toBe(1);
  });

  it("finishes the Check-in as plain planning: completed with no ratings and no planning answer", async () => {
    await enable();
    const { run, rituals } = await (await record({ kind: "checkIn", period: "2026-03-09", status: "completed", ratings: [] })).json() as { run: RitualRunDto; rituals: RitualsDto };
    expect(run).toMatchObject({ kind: "checkIn", ratings: [], planning: null });
    expect(rituals.checkIn.status).toBe("completed");
    expect(startOf(rituals.checkIn.taskId)).toBe("2026-03-11T08:00:00.000Z");
  });

  it("counts Evening review ratings, and old Check-in ratings, in the Weekly review and the Season review", async () => {
    clock = new Date("2026-03-15T16:00:00Z");
    await record({ kind: "checkIn", period: "2026-03-10", status: "completed", ratings: [{ goalId: "alice-fit", rating: "massive" }] });
    await record({ kind: "eveningReview", period: "2026-03-12", status: "completed", ratings: [{ goalId: "alice-fit", rating: "little", context: "Sick" }] });
    const week = await (await call("GET", `/rituals/weekly-review${q}`, { user: "alice" })).json() as WeeklyReviewDto;
    expect(week.goals[0]!.checkIns).toEqual([{ day: "2026-03-10", rating: "massive" }, { day: "2026-03-12", rating: "little" }]);
    const season = await (await call("GET", `/rituals/season-review${q}`, { user: "alice" })).json() as SeasonReviewDto;
    expect(season.goals[0]!.history).toEqual([
      { kind: "checkIn", period: "2026-03-10", rating: "massive", context: null },
      { kind: "eveningReview", period: "2026-03-12", rating: "little", context: "Sick" },
    ]);
  });
});

describe("Evening review redesign", () => {
  const evening = async (user = "alice") => (await (await call("GET", `/rituals/evening-review${q}`, { user })).json()) as EveningReviewDto;
  const reflection = { mood: 5, better: ["Start QC before opening messages"], stop: ["Checking my phone in bed"], kept: null, energy: [{ kind: "task", id: "run", title: "Morning run", rating: "energizing" }] };

  it("needs a signed-in user", async () => {
    expect((await call("GET", `/rituals/evening-review${q}`)).status).toBe(401);
  });

  it("returns today's goals, the day's finished tasks and past events, on the user's clock", async () => {
    // 07:00 UTC is 08:00 in Zurich on Tuesday 10 March.
    weekTasks = [{ userId: "alice", id: "run", projectId: null, status: "done", dueDate: new Date("2026-03-10T06:00:00Z"), dueDateEnd: new Date("2026-03-10T06:45:00Z"), completedAt: new Date("2026-03-10T06:50:00Z") }];
    dayItems = [
      { userId: "alice", kind: "task", id: "run", title: "Morning run", start: "2026-03-10T06:00:00.000Z", end: "2026-03-10T06:45:00.000Z", projectId: null },
      { userId: "alice", kind: "event", id: "sync", title: "Team sync", start: "2026-03-10T06:30:00.000Z", end: "2026-03-10T07:00:00.000Z", projectId: null },
      { userId: "alice", kind: "event", id: "later", title: "Dinner", start: "2026-03-10T18:00:00.000Z", end: "2026-03-10T19:00:00.000Z", projectId: null },
      { userId: "alice", kind: "task", id: "yesterday", title: "Old", start: "2026-03-09T10:00:00.000Z", end: null, projectId: null },
      { userId: "bob", kind: "task", id: "bob-book", title: "Read", start: "2026-03-10T06:00:00.000Z", end: null, projectId: null },
    ];
    const body = await evening();
    expect(body.period).toBe("2026-03-10");
    expect(body.status).toBeNull();
    expect(body.day.map(item => item.id)).toEqual(["run", "sync"]);
    expect(body.goals.find(goal => goal.goalId === "alice-fit")).toMatchObject({ completed: 1, scheduledMinutes: 45, keptMinutes: 45 });
    expect(body.lastStop).toBeNull();
  });

  it("saves the reflection with the goal ratings and shows it back", async () => {
    const response = await record({ kind: "eveningReview", period: "2026-03-10", status: "completed", ratings: [{ goalId: "alice-fit", rating: "solid" }], reflection });
    expect(response.status).toBe(201);
    expect(((await response.json()) as { run: RitualRunDto }).run.reflection).toEqual(reflection);
    const body = await evening();
    expect(body).toMatchObject({ status: "completed", reflection, ratings: [{ goalId: "alice-fit", rating: "solid", context: null }] });
    expect((await read()).eveningReview.status).toBe("completed");
  });

  it("asks about the last earlier review's stop items the next evening", async () => {
    await record({ kind: "eveningReview", period: "2026-03-08", status: "completed", ratings: [], reflection: { ...reflection, stop: ["Working after 21:00"] } });
    expect((await evening()).lastStop).toEqual({ period: "2026-03-08", items: ["Working after 21:00"] });
    expect((await evening("bob")).lastStop).toBeNull();
    // Monday's review already asked about it; Monday named nothing new, so Tuesday asks nothing.
    await record({ kind: "eveningReview", period: "2026-03-09", status: "completed", ratings: [], reflection: { ...reflection, stop: [] } });
    expect((await evening()).lastStop).toBeNull();
  });

  it("refuses a reflection on another ritual, on a skip, or out of range", async () => {
    const base = { kind: "eveningReview", period: "2026-03-10", status: "completed", ratings: [] };
    for (const body of [
      { ...base, kind: "weeklyReview", period: "2026-03-09", reflection },
      { ...base, status: "skipped", reflection },
      { ...base, reflection: { ...reflection, mood: 7 } },
      { ...base, reflection: { ...reflection, better: ["x".repeat(201)] } },
      { ...base, reflection: { ...reflection, energy: [reflection.energy[0], reflection.energy[0]] } },
      { ...base, reflection: { ...reflection, extra: true } },
    ]) expect((await record(body)).status, JSON.stringify(body).slice(0, 80)).toBe(400);
    expect((await record({ ...base, reflection: null })).status).toBe(201);
  });
});
