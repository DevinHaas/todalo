import { describe, expect, it } from "vitest";
import { createProgressRoutes } from "./progress-routes";

const app = (userId: string | null, marked: number[] = []) => createProgressRoutes({
  verify: async () => userId,
  allowedOrigins: new Set(["https://app.todalo.app"]),
  events: async () => [{ kind: "task", detail: null, at: new Date("2026-12-01T22:30:00Z") }],
  levelSeen: async () => 1,
  markLevelSeen: async (_userId, level) => { marked.push(level); },
  now: () => new Date("2026-12-02T11:00:00Z"),
});

const seen = (body: unknown, origin = "https://app.todalo.app") => new Request("http://localhost/api/v1/progress/level-seen", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
});

describe("GET /api/v1/progress", () => {
  it("refuses a signed-out caller", async () => {
    const response = await app(null).handle(new Request("http://localhost/api/v1/progress"));
    expect(response.status).toBe(401);
  });

  it("derives the user's progress in their time zone", async () => {
    const response = await app("u1").handle(new Request("http://localhost/api/v1/progress?timeZone=Europe/Zurich"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json() as { level: unknown; levelSeen: number; streak: { current: number }; badges: { id: string; earnedAt: string | null }[] };
    expect(body.level).toMatchObject({ level: 1, xp: 10 });
    expect(body.levelSeen).toBe(1);
    // 23:30 Zurich on Dec 1: a night owl, active yesterday.
    expect(body.badges.find(b => b.id === "night-owl")?.earnedAt).not.toBeNull();
    expect(body.streak.current).toBe(1);
  });
});

describe("POST /api/v1/progress/level-seen", () => {
  it("records the level shown", async () => {
    const marked: number[] = [];
    const response = await app("u1", marked).handle(seen({ level: 4 }));
    expect(response.status).toBe(200);
    expect(marked).toEqual([4]);
  });

  it("refuses junk, a foreign origin and a signed-out caller", async () => {
    const marked: number[] = [];
    for (const level of [0, 2.5, "4", null]) expect((await app("u1", marked).handle(seen({ level }))).status).toBe(400);
    expect((await app("u1", marked).handle(seen({ level: 4 }, "https://evil.example"))).status).toBe(403);
    expect((await app(null, marked).handle(seen({ level: 4 }))).status).toBe(401);
    expect(marked).toEqual([]);
  });
});
