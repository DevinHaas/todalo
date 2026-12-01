import { beforeEach, describe, expect, it } from "vitest";
import type { PushSubscriptionInput } from "@todalo/server/push";
import { createPushRoutes } from "./push-routes";

type Row = PushSubscriptionInput & { userId: string };
let rows: Row[];
beforeEach(() => { rows = []; });

const key = (row: PushSubscriptionInput) => row.kind === "web" ? row.endpoint : row.token;
const routes = (vapidPublicKey: string | null, apns = true) => createPushRoutes({
  verify: async (headers) => headers.get("authorization")?.replace("Bearer ", "") ?? headers.get("cookie")?.replace("session=", "") ?? null,
  allowedOrigins: new Set(["http://localhost:5173"]),
  vapidPublicKey,
  apns,
  save: async (userId, subscription) => { rows = [...rows.filter(row => key(row) !== key(subscription)), { ...subscription, userId }]; },
  remove: async (userId, endpoint) => { rows = rows.filter(row => row.userId !== userId || key(row) !== endpoint); },
});
const app = routes("BPublicKey");

const call = async (method: string, init: { user?: string; cookie?: string; origin?: string; body?: unknown } = {}, target = app) => {
  const headers = new Headers();
  if (init.user) headers.set("authorization", `Bearer ${init.user}`);
  if (init.cookie) headers.set("cookie", `session=${init.cookie}`);
  if (init.origin) headers.set("origin", init.origin);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  const body = init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body);
  return target.handle(new Request("http://localhost/api/v1/push", { method, headers, body }));
};

const web = { kind: "web", endpoint: "https://fcm.googleapis.com/fcm/send/abc:def", p256dh: `B${"x".repeat(86)}`, auth: "a".repeat(22), timeZone: "Europe/Zurich" } as const;
const apns = { kind: "apns", token: "0f".repeat(32), environment: "development", timeZone: "America/New_York" } as const;

describe("push subscriptions", () => {
  it("hands out the VAPID public key, or null while Web Push is off", async () => {
    const config = async (target: typeof app) => (await target.handle(new Request("http://localhost/api/v1/push/config"))).json();
    expect(await config(app)).toEqual({ vapidPublicKey: "BPublicKey" });
    expect(await config(routes(null))).toEqual({ vapidPublicKey: null });
  });

  it("saves a browser's subscription and an APNs token, with no body back", async () => {
    const response = await call("PUT", { user: "alice", body: web });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect((await call("PUT", { user: "alice", body: apns })).status).toBe(204);
    expect(rows).toEqual([{ ...web, userId: "alice" }, { ...apns, userId: "alice" }]);
  });

  it("refuses a kind whose sender is not configured (404), so the client keeps the stream", async () => {
    expect((await call("PUT", { user: "alice", body: web }, routes(null))).status).toBe(404);
    expect((await call("PUT", { user: "alice", body: apns }, routes("BPublicKey", false))).status).toBe(404);
    expect((await call("PUT", { user: "alice", body: web }, routes("BPublicKey", false))).status).toBe(204);
    expect(rows.map(row => row.kind)).toEqual(["web"]);
  });

  it("re-saving updates in place; a device signed in as someone else moves to them", async () => {
    await call("PUT", { user: "alice", body: apns });
    await call("PUT", { user: "alice", body: { ...apns, environment: "production" } });
    expect(rows).toEqual([{ ...apns, environment: "production", userId: "alice" }]);
    await call("PUT", { user: "bob", body: apns });
    expect(rows).toEqual([{ ...apns, userId: "bob" }]);
  });

  it("falls back to UTC for an unknown time zone", async () => {
    await call("PUT", { user: "alice", body: { ...web, timeZone: "Mars/Olympus" } });
    expect(rows[0]!.timeZone).toBe("UTC");
  });

  it("refuses anything but the two exact shapes", async () => {
    const bodies = [
      { ...web, extra: true },
      { ...web, endpoint: "http://fcm.googleapis.com/fcm/send/abc" }, // not https
      { ...web, endpoint: "https://internal.example/hook" }, // not a push service
      { ...web, endpoint: "https://fcm.googleapis.com:8443/fcm/send/abc" }, // an explicit port
      { ...web, p256dh: "short" },
      { ...web, auth: "a+b/".repeat(6) }, // not base64url
      { ...web, token: apns.token },
      { ...apns, token: apns.token.toUpperCase() },
      { ...apns, token: "0f".repeat(16) }, // 32 hex: too short
      { ...apns, environment: "staging" },
      { kind: "apns", token: apns.token, environment: "production" }, // no time zone
      { kind: "fcm", token: apns.token, timeZone: "UTC" },
      "{not json",
    ];
    for (const body of bodies) expect((await call("PUT", { user: "alice", body })).status, JSON.stringify(body)).toBe(400);
    expect(rows).toEqual([]);
  });

  it("deletes only the caller's subscription, by endpoint or token", async () => {
    await call("PUT", { user: "alice", body: web });
    await call("PUT", { user: "bob", body: apns });
    expect((await call("DELETE", { user: "alice", body: { token: apns.token } })).status).toBe(204);
    expect(rows.map(row => row.userId)).toEqual(["alice", "bob"]);
    expect((await call("DELETE", { user: "alice", body: { endpoint: web.endpoint } })).status).toBe(204);
    expect((await call("DELETE", { user: "bob", body: { token: apns.token } })).status).toBe(204);
    expect(rows).toEqual([]);
    expect((await call("DELETE", { user: "bob", body: { endpoint: web.endpoint, token: apns.token } })).status).toBe(400);
  });

  it("guards writes: 401 without a session, 403 for cookie writes from another origin", async () => {
    for (const method of ["PUT", "DELETE"]) {
      const body = method === "PUT" ? web : { endpoint: web.endpoint };
      expect((await call(method, { origin: "http://localhost:5173", body })).status).toBe(401);
      expect((await call(method, { cookie: "alice", origin: "https://evil.example", body })).status).toBe(403);
      expect((await call(method, { cookie: "alice", origin: "http://localhost:5173", body })).status).toBe(204);
    }
  });
});
