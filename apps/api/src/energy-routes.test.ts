import { beforeEach, describe, expect, it } from "vitest";
import type { EnergyRatingDto, EnergyRatingsDto, EnergySubject, EnergyValue } from "@todalo/server/energy";
import { createEnergyRoutes } from "./energy-routes";

type Row = EnergyRatingDto & { userId: string };
let clock: Date;
let rows: Row[];
const tasks = new Map([
  // alice's: scheduled this morning, a recurring one due tomorrow, an undated done one, an undated open one.
  ["morning", { userId: "alice", dueDate: new Date("2026-02-18T08:00:00Z"), completedAt: null, status: "todo" }],
  ["tomorrow", { userId: "alice", dueDate: new Date("2026-02-19T08:00:00Z"), completedAt: null, status: "todo" }],
  ["early", { userId: "alice", dueDate: new Date("2026-02-20T08:00:00Z"), completedAt: new Date("2026-02-17T10:00:00Z"), status: "done" }],
  ["undated-done", { userId: "alice", dueDate: null, completedAt: new Date("2026-02-17T16:00:00Z"), status: "done" }],
  ["undated", { userId: "alice", dueDate: null, completedAt: null, status: "todo" }],
]);
const events = new Map([
  ["standup", { userId: "alice", start: new Date("2026-02-18T09:00:00Z") }],
  ["later", { userId: "alice", start: new Date("2026-02-18T15:00:00Z") }],
]);

beforeEach(() => {
  clock = new Date("2026-02-18T12:00:00Z");
  rows = [];
});

const key = (row: { taskId: string | null; eventId: string | null; occurrence: string }) => `${row.taskId ?? ""}|${row.eventId ?? ""}|${row.occurrence}`;
const app = createEnergyRoutes({
  verify: async (headers) => headers.get("authorization")?.replace("Bearer ", "") ?? headers.get("cookie")?.replace("session=", "") ?? null,
  allowedOrigins: new Set(["http://localhost:5173"]),
  task: async (userId, id) => { const task = tasks.get(id); return task?.userId === userId ? task : null; },
  event: async (userId, id) => { const event = events.get(id); return event?.userId === userId ? event : null; },
  save: async (userId, subject: EnergySubject, rating: EnergyValue | null) => {
    const row = { taskId: "taskId" in subject ? subject.taskId : null, eventId: "eventId" in subject ? subject.eventId : null, occurrence: subject.occurrence.toISOString() };
    rows = rows.filter(item => key(item) !== key(row));
    if (rating) rows.push({ ...row, rating, userId });
  },
  list: async (userId, since) => rows.filter(row => row.userId === userId && new Date(row.occurrence) >= since).map(({ userId: _, ...row }) => row),
  now: () => clock,
});

const call = async (method: string, init: { user?: string; cookie?: string; origin?: string; body?: unknown } = {}) => {
  const headers = new Headers();
  if (init.user) headers.set("authorization", `Bearer ${init.user}`);
  if (init.cookie) headers.set("cookie", `session=${init.cookie}`);
  if (init.origin) headers.set("origin", init.origin);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  return app.handle(new Request("http://localhost/api/v1/energy", { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) }));
};
const rate = async (body: unknown, user = "alice") => call("PUT", { user, body });
const ratings = async (user = "alice") => ((await (await call("GET", { user })).json()) as EnergyRatingsDto).ratings;

describe("energy ratings", () => {
  it("rates a started task's occurrence (its due date) and a past event's start", async () => {
    expect((await rate({ taskId: "morning", rating: "draining" })).status).toBe(200);
    const response = await rate({ eventId: "standup", rating: "energizing" });
    expect(((await response.json()) as EnergyRatingsDto).ratings).toEqual([
      { taskId: "morning", eventId: null, occurrence: "2026-02-18T08:00:00.000Z", rating: "draining" },
      { taskId: null, eventId: "standup", occurrence: "2026-02-18T09:00:00.000Z", rating: "energizing" },
    ]);
  });

  it("rates a done task even when due later, and an undated done task at its completion", async () => {
    await rate({ taskId: "early", rating: "energizing" });
    await rate({ taskId: "undated-done", rating: "draining" });
    expect(await ratings()).toEqual([
      { taskId: "early", eventId: null, occurrence: "2026-02-20T08:00:00.000Z", rating: "energizing" },
      { taskId: "undated-done", eventId: null, occurrence: "2026-02-17T16:00:00.000Z", rating: "draining" },
    ]);
  });

  it("refuses an occurrence that has not started: a future task or event, an undated open task", async () => {
    for (const body of [{ taskId: "tomorrow", rating: "draining" }, { eventId: "later", rating: "draining" }, { taskId: "undated", rating: "energizing" }]) {
      const response = await rate(body);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "NOT_STARTED" });
    }
    expect(rows).toEqual([]);
  });

  it("replaces a rating on the same occurrence and clears it with null", async () => {
    await rate({ taskId: "morning", rating: "draining" });
    await rate({ taskId: "morning", rating: "energizing" });
    expect(await ratings()).toEqual([{ taskId: "morning", eventId: null, occurrence: "2026-02-18T08:00:00.000Z", rating: "energizing" }]);
    await rate({ taskId: "morning", rating: null });
    expect(await ratings()).toEqual([]);
  });

  it("is per occurrence: a recurring task's next date is a new rating", async () => {
    await rate({ taskId: "morning", rating: "draining" });
    tasks.set("morning", { ...tasks.get("morning")!, dueDate: new Date("2026-02-18T11:00:00Z") });
    await rate({ taskId: "morning", rating: "energizing" });
    expect((await ratings()).map(row => [row.occurrence, row.rating])).toEqual([["2026-02-18T08:00:00.000Z", "draining"], ["2026-02-18T11:00:00.000Z", "energizing"]]);
    tasks.set("morning", { ...tasks.get("morning")!, dueDate: new Date("2026-02-18T08:00:00Z") });
  });

  it("lists only the last 90 days and only the caller's ratings", async () => {
    await rate({ taskId: "morning", rating: "draining" });
    expect(await ratings("bob")).toEqual([]);
    clock = new Date("2026-05-20T12:00:00Z");
    expect(await ratings()).toEqual([]);
  });

  it("404s another user's task or event, 400s bad input", async () => {
    expect((await rate({ taskId: "morning", rating: "draining" }, "bob")).status).toBe(404);
    expect((await rate({ eventId: "standup", rating: "draining" }, "bob")).status).toBe(404);
    expect((await rate({ taskId: "morning", rating: "tired" })).status).toBe(400);
    expect((await rate({ taskId: "morning", eventId: "standup", rating: "draining" })).status).toBe(400);
    expect((await rate({ rating: "draining" })).status).toBe(400);
  });

  it("guards: 401 without a session, 403 for cookie writes from another origin", async () => {
    expect((await call("GET")).status).toBe(401);
    expect((await call("PUT", { origin: "http://localhost:5173", body: { taskId: "morning", rating: "draining" } })).status).toBe(401);
    expect((await call("PUT", { cookie: "alice", origin: "https://evil.example", body: { taskId: "morning", rating: "draining" } })).status).toBe(403);
    expect((await call("PUT", { cookie: "alice", origin: "http://localhost:5173", body: { taskId: "morning", rating: "draining" } })).status).toBe(200);
  });
});
