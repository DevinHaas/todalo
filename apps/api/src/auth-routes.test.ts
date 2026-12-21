import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createSessionAuth } from "../../../packages/auth/src/config";
import { createAuthRoutes } from "./auth-routes";

function fixture(expiresIn = 3600, membership?: Parameters<typeof createAuthRoutes>[1], onUserDeleted?: (userId: string) => Promise<void>) {
  const auth = createSessionAuth({
    onUserDeleted,
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
    baseURL: "http://localhost:3000",
    secret: "ticket-two-test-secret-at-least-32-characters",
    trustedOrigins: ["http://localhost:5173"],
    session: { expiresIn },
    logger: { disabled: true },
  });
  const app = createAuthRoutes(auth, membership);
  const request = (path: string, init?: RequestInit) => app.handle(new Request(`http://localhost:3000${path}`, init));
  return { auth, request };
}

async function signIn(request: ReturnType<typeof fixture>["request"]) {
  return request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5173" },
    body: JSON.stringify({ name: "Test User", email: "native@example.test", password: "test-password-123" }),
  });
}

afterEach(() => vi.useRealTimers());

describe("shared account authentication", () => {
  it("resets a forgotten password with the emailed token, signing every device out", async () => {
    let sent: { email: string; token: string } | null = null;
    const auth = createSessionAuth({
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      baseURL: "http://localhost:3000",
      secret: "ticket-two-test-secret-at-least-32-characters",
      trustedOrigins: ["http://localhost:5173"],
      logger: { disabled: true },
      sendResetPassword: async (user, token) => { sent = { email: user.email, token }; },
    });
    const app = createAuthRoutes(auth);
    const request = (path: string, body: unknown, headers: Record<string, string> = {}) => app.handle(new Request(`http://localhost:3000${path}`, {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:5173", ...headers }, body: JSON.stringify(body),
    }));
    const oldToken = (await signIn((path, init) => app.handle(new Request(`http://localhost:3000${path}`, init)))).headers.get("set-auth-token")!;

    expect((await request("/api/auth/request-password-reset", { email: "nobody@example.test" })).ok).toBe(true);
    expect(sent).toBeNull();
    expect((await request("/api/auth/request-password-reset", { email: "native@example.test" })).ok).toBe(true);
    expect(sent!.email).toBe("native@example.test");

    expect((await request("/api/auth/reset-password", { token: sent!.token, newPassword: "a-new-password-456" })).ok).toBe(true);
    const reused = await request("/api/auth/reset-password", { token: sent!.token, newPassword: "another-password-789" });
    expect(((await reused.json()) as { code?: string }).code).toBe("INVALID_TOKEN");
    expect((await app.handle(new Request("http://localhost:3000/api/v1/account", { headers: { authorization: `Bearer ${oldToken}` } }))).status).toBe(401);
    expect((await request("/api/auth/sign-in/email", { email: "native@example.test", password: "test-password-123" })).ok).toBe(false);
    expect((await request("/api/auth/sign-in/email", { email: "native@example.test", password: "a-new-password-456" })).ok).toBe(true);
  });

  it("saves a small uploaded profile photo and refuses anything else", async () => {
    const { request } = fixture();
    const token = (await signIn(request)).headers.get("set-auth-token")!;
    const setPhoto = (image: string | null) => request("/api/auth/update-user", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ image }),
    });
    const photo = (async () => ((await (await request("/api/v1/account", { headers: { authorization: `Bearer ${token}` } })).json()) as { user: { image: string | null } }).user.image);
    expect((await setPhoto("data:image/jpeg;base64,/9j/4AAQ")).ok).toBe(true);
    expect(await photo()).toBe("data:image/jpeg;base64,/9j/4AAQ");
    expect((await setPhoto("javascript:alert(1)")).ok).toBe(false);
    expect(await photo()).toBe("data:image/jpeg;base64,/9j/4AAQ");
    expect((await setPhoto(null)).ok).toBe(true);
    expect(await photo()).toBeNull();
  });

  it("adds the member badge to the account when membership is known", async () => {
    const { request } = fixture(3600, async () => ({ number: 42, since: "2026-06-14T00:00:00.000Z", founding: true, foundersLeft: 12, plan: "pro" as const, enforced: false, trialEndsAt: null, trialOfferAt: null, billing: false }));
    const cookie = (await signIn(request)).headers.get("set-cookie")!.split(";")[0];
    const body = await (await request("/api/v1/account", { headers: { cookie } })).json() as { member?: unknown };
    expect(body.member).toEqual({ number: 42, since: "2026-06-14T00:00:00.000Z", founding: true, foundersLeft: 12, plan: "pro", enforced: false, trialEndsAt: null, trialOfferAt: null, billing: false });
  });

  it("preserves browser cookies and returns only safe account identity", async () => {
    const { request } = fixture();
    const login = await request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({ name: "Test User", email: "native@example.test", password: "test-password-123" }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const account = await request("/api/v1/account", { headers: { cookie } });
    expect(account.status).toBe(200);
    expect(await account.json()).toEqual({
      user: { id: expect.any(String), name: "Test User", email: "native@example.test", image: null, emailVerified: false },
      expiresAt: expect.any(String),
    });
  });

  it("accepts a signed native bearer session and revokes it on sign-out", async () => {
    const { request } = fixture();
    const login = await signIn(request);
    const headers = { authorization: `Bearer ${login.headers.get("set-auth-token")}` };
    expect((await request("/api/v1/account", { headers })).status).toBe(200);
    expect((await request("/api/auth/sign-out", { method: "POST", headers })).status).toBe(200);
    expect((await request("/api/v1/account", { headers })).status).toBe(401);
  });

  it("an existing email/password account can sign in again after logout", async () => {
    const { request } = fixture();
    const registration = await signIn(request);
    const headers = { authorization: `Bearer ${registration.headers.get("set-auth-token")}` };
    await request("/api/auth/sign-out", { method: "POST", headers });
    const login = await request("/api/auth/sign-in/email", {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({ email: "native@example.test", password: "test-password-123" }),
    });
    expect(login.status).toBe(200);
    expect((await request("/api/v1/account", { headers: { authorization: `Bearer ${login.headers.get("set-auth-token")}` } })).status).toBe(200);
  });

  it("rejects unsigned, malformed and expired bearer sessions", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { request } = fixture(1);
    const login = await signIn(request);
    const payload = await login.json() as { token: string };
    expect((await request("/api/v1/account", { headers: { authorization: `Bearer ${payload.token}` } })).status).toBe(401);
    expect((await request("/api/v1/account", { headers: { authorization: "Bearer invalid.signature" } })).status).toBe(401);
    vi.setSystemTime(new Date(Date.now() + 2000));
    expect((await request("/api/v1/account", { headers: { authorization: `Bearer ${login.headers.get("set-auth-token")}` } })).status).toBe(401);
  });

  it("rejects cookie sign-out from missing and untrusted origins without revoking the session", async () => {
    const { request } = fixture();
    const login = await signIn(request);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    for (const headers of [new Headers({ cookie }), new Headers({ cookie, origin: "https://attacker.example" })]) {
      expect((await request("/api/auth/sign-out", { method: "POST", headers })).status).toBe(403);
    }
    expect((await request("/api/v1/account", { headers: { cookie } })).status).toBe(200);
    expect((await request("/api/auth/sign-out", { method: "POST", headers: { cookie, origin: "http://localhost:5173" } })).status).toBe(200);
    expect((await request("/api/v1/account", { headers: { cookie } })).status).toBe(401);
  });

  it("rejects a cross-site login attempt before a cookie is present", async () => {
    const { request } = fixture();
    expect((await request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://attacker.example", "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" },
      body: JSON.stringify({ email: "native@example.test", password: "test-password-123" }),
    })).status).toBe(403);
  });

  it("deletes the account with the password, then the session no longer works", async () => {
    const deleted: string[] = [];
    const { request } = fixture(3600, undefined, async (id) => { deleted.push(id); });
    const token = (await signIn(request)).headers.get("set-auth-token")!;
    const bearer = { "content-type": "application/json", authorization: `Bearer ${token}` };
    const remove = (password: string) => request("/api/auth/delete-user", { method: "POST", headers: bearer, body: JSON.stringify({ password }) });
    const wrong = await remove("not-my-password");
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { code: string }).code).toBe("INVALID_PASSWORD");
    expect((await request("/api/v1/account", { headers: bearer })).status).toBe(200);
    expect((await remove("test-password-123")).status).toBe(200);
    expect(deleted).toHaveLength(1);
    expect((await request("/api/v1/account", { headers: bearer })).status).toBe(401);
    expect((await request("/api/auth/sign-in/email", {
      method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({ email: "native@example.test", password: "test-password-123" }),
    })).status).toBe(401);
  });

  it("asks a day-old session without a password to sign in again", async () => {
    const { request } = fixture(7 * 86400);
    const token = (await signIn(request)).headers.get("set-auth-token")!;
    vi.useFakeTimers({ now: Date.now() + 2 * 86400 * 1000 });
    const response = await request("/api/auth/delete-user", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: "{}" });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { code: string }).code).toBe("SESSION_EXPIRED");
  });
});
