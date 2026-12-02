import { beforeEach, describe, expect, it } from "vitest";
import type { DayContext, DraftTask } from "@todalo/server/drafts";
import type { StatusInputs } from "@todalo/server/goal-status";
import type { NudgeDto, NudgesDto } from "@todalo/server/nudges";
import { defaultRitualSettings, type RitualSettingsDto, type RunStatus, type WorkReminderDto } from "@todalo/server/ritual-dto";
import { createNudgeRoutes } from "./nudge-routes";

// Season from Mon 2 Feb 2026 (84 days); now Sun 22 Feb 13:00 UTC, its third week nearly over.
let clock: Date;
let settings: RitualSettingsDto;
let workReminder: WorkReminderDto;
let completed: boolean;
let checkIn: RunStatus | null;
let inputs: StatusInputs;
let tasks: DraftTask[];
let log: { userId: string; key: string; day: string }[];
/** Keys another device claims just before this one. */
let taken: Set<string>;
let reads: string[];

const v1 = new Date("2026-02-01T00:00:00Z");
const task = (id: string, due: string | null, extra: Partial<DraftTask> = {}): DraftTask =>
  ({ id, title: id, status: "todo", projectId: null, parentId: null, dueDate: due ? new Date(due) : null, dueDateEnd: null, updatedAt: v1, ...extra });
const done = (id: string, at: string) => ({ id, projectId: null, status: "done" as const, dueDate: new Date(at), dueDateEnd: null, completedAt: new Date(at) });
/** Three goal tasks done in each of the first two weeks and none in the third: On track last week, Adjust now. */
const dropping = (): StatusInputs => {
  const work = ["2026-02-03", "2026-02-04", "2026-02-05", "2026-02-10", "2026-02-11", "2026-02-12"].map((day, index) => done(`w${index}`, `${day}T09:00:00Z`));
  return { links: { projects: [], tasks: work.map(item => ({ goalId: "fit", taskId: item.id })) }, tasks: work, ratings: [], milestones: [], reviewed: true };
};

beforeEach(() => {
  clock = new Date("2026-02-22T13:00:00Z");
  settings = structuredClone({ ...defaultRitualSettings, checkIn: { enabled: true, time: "09:00" } });
  checkIn = null;
  workReminder = { enabled: false, time: "14:00" };
  completed = false;
  inputs = { links: { projects: [], tasks: [] }, tasks: [], ratings: [], milestones: [], reviewed: true };
  tasks = [];
  log = [];
  taken = new Set();
  reads = [];
});

const context = (): DayContext => ({
  tasks,
  goals: [{ goalId: "fit", title: "Become fit", tier: "primary" }, { goalId: "side", title: "Side project", tier: "secondary" }],
  links: { projects: [{ goalId: "fit", projectId: "gym" }], tasks: [{ goalId: "fit", taskId: "run" }, { goalId: "side", taskId: "sketch" }, { goalId: "fit", taskId: "later" }, { goalId: "fit", taskId: "stretched" }, { goalId: "fit", taskId: "yesterday" }, { goalId: "fit", taskId: "ritual" }] },
  fixedTaskIds: ["ritual"],
});

const app = createNudgeRoutes({
  verify: async (headers) => headers.get("authorization")?.replace("Bearer ", "") ?? headers.get("cookie")?.replace("session=", "") ?? null,
  allowedOrigins: new Set(["http://localhost:5173"]),
  settings: async () => ({ settings, workReminder, taskIds: { checkIn: null, eveningReview: null } }),
  runStatus: async () => checkIn,
  season: async (userId) => userId === "alice" ? {
    season: { id: "s1", startDate: "2026-02-02", lengthDays: 84, endedAt: null },
    goals: [
      { id: "sg2", goalId: "side", title: "Side project", color: "blue", archivedAt: null, tier: "secondary", target: "", carriedFromId: null },
      { id: "sg1", goalId: "fit", title: "Become fit", color: "green", archivedAt: null, tier: "primary", target: "", carriedFromId: null },
    ],
  } : null,
  statusInputs: async () => { reads.push("status"); return inputs; },
  dayContext: async () => { reads.push("tasks"); return context(); },
  completedSince: async () => completed,
  sent: async (userId, day, keys) => ({ today: log.filter(row => row.userId === userId && row.day === day).length, sent: new Set(log.filter(row => row.userId === userId && keys.includes(row.key)).map(row => row.key)) }),
  claim: async (userId, day, nudges) => nudges.flatMap(nudge => {
    if (taken.has(nudge.key) || log.some(row => row.userId === userId && row.key === nudge.key)) return [];
    log.push({ userId, key: nudge.key, day });
    return [nudge.key];
  }),
  now: () => clock,
});

const call = async (init: { user?: string; cookie?: string; origin?: string; zone?: string } = { user: "alice" }) => {
  const headers = new Headers();
  if (init.user) headers.set("authorization", `Bearer ${init.user}`);
  if (init.cookie) headers.set("cookie", `session=${init.cookie}`);
  if (init.origin) headers.set("origin", init.origin);
  return app.handle(new Request(`http://localhost/api/v1/nudges?timeZone=${init.zone ?? "UTC"}`, { method: "POST", headers }));
};
const nudges = async (user = "alice") => ((await (await call({ user })).json()) as NudgesDto).nudges;
const keys = (list: NudgeDto[]) => list.map(nudge => nudge.key);

describe("accountability notifications", () => {
  it("nudges when a goal drops to Adjust, once per goal, week and band", async () => {
    settings.checkIn.enabled = false;
    inputs = dropping();
    expect(await nudges()).toEqual([{
      key: "status:fit:w3:adjust", kind: "statusDrop", goalId: "fit", taskId: null,
      title: "Become fit is Adjust", body: "It was On track last week. Give it time on your schedule, or ask the Coach how to adjust.",
    }]);
    expect(await nudges()).toEqual([]);
  });

  it("does not nudge a goal that was already that low last week", async () => {
    settings.checkIn.enabled = false;
    expect(await nudges()).toEqual([]);
    expect(reads).toEqual(["status", "tasks"]);
  });

  it("nudges a primary-goal task scheduled today whose time has passed undone", async () => {
    settings.checkIn.enabled = false;
    tasks = [
      task("run", "2026-02-22T08:00:00Z", { dueDateEnd: new Date("2026-02-22T09:00:00Z") }),
      task("sketch", "2026-02-22T08:00:00Z", { dueDateEnd: new Date("2026-02-22T09:00:00Z") }), // secondary goal
      task("later", "2026-02-22T15:00:00Z"), // still ahead
      task("stretched", "2026-02-22T12:45:00Z"), // no end: runs 30 minutes, until 13:15
      task("lift", "2026-02-22T10:00:00Z", { projectId: "gym", status: "done" }), // done
      task("yesterday", "2026-02-21T08:00:00Z"),
      task("ritual", "2026-02-22T08:00:00Z"), // the Check-in item
      task("allday", "2026-02-22T00:00:00Z", { projectId: "gym" }), // no time of day
    ];
    expect(await nudges()).toEqual([{
      key: "task:run:2026-02-22T08:00:00.000Z", kind: "missedTask", goalId: "fit", taskId: "run",
      title: "Missed: run", body: "Planned at 08:00 for Become fit. Move it to a new slot or mark it done.",
    }]);
    clock = new Date("2026-02-22T13:20:00Z");
    expect(keys(await nudges())).toEqual(["task:stretched:2026-02-22T12:45:00.000Z"]);
  });

  it("reads tasks on the user's clock", async () => {
    settings.checkIn.enabled = false;
    // 22:30 on 21 Feb in New York is 03:30 UTC on the 22nd: yesterday there, so no nudge.
    tasks = [task("run", "2026-02-22T03:30:00Z")];
    expect(await (await call({ user: "alice", zone: "America/New_York" })).json()).toEqual({ nudges: [] });
    expect(keys(await nudges())).toEqual(["task:run:2026-02-22T03:30:00.000Z"]);
  });

  it("nudges a missed Check-in two hours after its time, not when done or skipped", async () => {
    clock = new Date("2026-02-22T10:59:00Z");
    expect(await nudges()).toEqual([]);
    checkIn = "skipped";
    clock = new Date("2026-02-22T11:00:00Z");
    expect(await nudges()).toEqual([]);
    checkIn = null;
    expect(await nudges()).toEqual([{ key: "checkin:2026-02-22", kind: "missedCheckIn", goalId: null, taskId: null, title: "You skipped today's Check-in", body: "Take two minutes to plan today around your goals." }]);
  });

  it("sends at most two a day, status drops first; the next day starts again", async () => {
    inputs = dropping();
    tasks = [task("run", "2026-02-22T08:00:00Z"), task("stretched", "2026-02-22T09:00:00Z")];
    expect(keys(await nudges())).toEqual(["status:fit:w3:adjust", "task:run:2026-02-22T08:00:00.000Z"]);
    reads = [];
    expect(await nudges()).toEqual([]);
    expect(reads).toEqual([]);
    // Monday starts season week 4: the goal falls on from Adjust to Off track, a new drop.
    clock = new Date("2026-02-23T12:00:00Z");
    tasks = [task("run", "2026-02-23T08:00:00Z")];
    expect(keys(await nudges())).toEqual(["status:fit:w4:off_track", "task:run:2026-02-23T08:00:00.000Z"]);
  });

  it("stays quiet in quiet hours (past midnight too) and with every trigger off", async () => {
    tasks = [task("run", "2026-02-22T08:00:00Z")];
    settings.nudges = { ...settings.nudges, quietStart: "12:30", quietEnd: "07:00" };
    expect(await nudges()).toEqual([]);
    settings.nudges = { statusDrop: false, missedTask: false, missedCheckIn: false, quietStart: "22:00", quietEnd: "07:00" };
    expect(await nudges()).toEqual([]);
    expect(reads).toEqual([]);
    settings.nudges = { ...settings.nudges, missedTask: true };
    expect(keys(await nudges())).toEqual(["task:run:2026-02-22T08:00:00.000Z"]);
    expect(reads).toEqual(["tasks"]);
  });

  it("returns only what this device claimed (another just sent the rest)", async () => {
    settings.checkIn.enabled = false;
    tasks = [task("run", "2026-02-22T08:00:00Z"), task("stretched", "2026-02-22T09:00:00Z")];
    taken = new Set(["task:run:2026-02-22T08:00:00.000Z"]);
    expect(keys(await nudges())).toEqual(["task:stretched:2026-02-22T09:00:00.000Z"]);
  });

  it("reminds once a day at the work reminder's time when nothing was completed", async () => {
    settings.checkIn.enabled = false;
    workReminder = { enabled: true, time: "13:30" };
    expect(await nudges()).toEqual([]);
    clock = new Date("2026-02-22T13:30:00Z");
    expect(await nudges()).toEqual([{ key: "idle:2026-02-22", kind: "idleDay", goalId: null, taskId: null, title: "Nothing ticked off yet today", body: "Pick one task and start it now. Small progress still counts." }]);
    expect(await nudges()).toEqual([]);
    clock = new Date("2026-02-23T13:30:00Z");
    completed = true;
    expect(await nudges()).toEqual([]);
  });

  it("without a season, only the Check-in can nudge", async () => {
    clock = new Date("2026-02-22T12:00:00Z");
    expect(keys(await nudges("bob"))).toEqual(["checkin:2026-02-22"]);
  });

  it("guards: 401 without a session, 403 for cookie writes from another origin", async () => {
    expect((await call({ origin: "http://localhost:5173" })).status).toBe(401);
    expect((await call({ cookie: "alice", origin: "https://evil.example" })).status).toBe(403);
    expect((await call({ cookie: "alice", origin: "http://localhost:5173" })).status).toBe(200);
  });
});
