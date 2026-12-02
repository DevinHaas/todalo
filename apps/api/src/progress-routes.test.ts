import { describe, expect, it } from "vitest";
import { createProgressRoutes } from "./progress-routes";

const app = (userId: string | null) => createProgressRoutes({
  verify: async () => userId,
  events: async () => [{ kind: "task", detail: null, at: new Date("2026-12-01T22:30:00Z") }],
  now: () => new Date("2026-12-02T11:00:00Z"),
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
    const body = await response.json() as { level: unknown; streak: { current: number }; badges: { id: string; earnedAt: string | null }[] };
    expect(body.level).toMatchObject({ level: 1, xp: 10 });
    // 23:30 Zurich on Dec 1: a night owl, active yesterday.
    expect(body.badges.find(b => b.id === "night-owl")?.earnedAt).not.toBeNull();
    expect(body.streak.current).toBe(1);
  });
});
