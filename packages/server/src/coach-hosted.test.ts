// The hosted Coach: Pro, trial and Lifetime without an own provider run on todalo's model, within a daily cap.
import { describe, expect, it } from "vitest";
import { coachErrorDto, CoachModelError, createCoachModel, pickCoachProvider, type ConfiguredProvider } from "./coach";

// coach-store imports the database client; neon-http only connects on a query, so any URL loads it.
process.env.DATABASE_URL ??= "postgres://test:test@localhost/test";
const { hostedCoach, withHosted } = await import("./coach-store");

const env = { GEMINI_API_KEY: "server-key" };
const own: ConfiguredProvider = { provider: "anthropic", model: "claude-sonnet-5-5", baseUrl: null, apiKey: "sk-own", keyLast4: "-own", configuredAt: new Date(), usable: true };
const running = (configured: ConfiguredProvider[]) => pickCoachProvider(configured, null).provider;

describe("withHosted", () => {
  it("runs a paid plan without a provider on the hosted model", () => {
    const provider = running(withHosted([], "u1", true, env));
    expect(provider).toMatchObject({ provider: "hosted", model: "gemini-3.5-flash-lite", apiKey: "server-key", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", hosted: { userId: "u1", dailyCap: 100 } });
  });
  it("leaves Free without a provider (NO_PROVIDER)", () => {
    expect(running(withHosted([], "u1", false, env))).toBeNull();
  });
  it("lets the user's own provider win, even one that cannot run", () => {
    expect(running(withHosted([own], "u1", true, env))?.provider).toBe("anthropic");
    expect(running(withHosted([{ ...own, usable: false }], "u1", true, env))).toBeNull();
  });
  it("is off without a server key", () => {
    expect(running(withHosted([], "u1", true, {}))).toBeNull();
  });
  it("reads the model, endpoint, key and cap from the environment", () => {
    expect(hostedCoach("u1", { COACH_HOSTED_API_KEY: "k", GEMINI_API_KEY: "g", COACH_HOSTED_MODEL: "m", COACH_HOSTED_BASE_URL: "https://x.test/v1/", COACH_HOSTED_DAILY_CAP: "3" }))
      .toMatchObject({ apiKey: "k", model: "m", baseUrl: "https://x.test/v1", hosted: { dailyCap: 3 } });
    expect(hostedCoach("u1", { ...env, COACH_HOSTED_DAILY_CAP: "lots" })?.hosted?.dailyCap).toBe(100);
  });
});

describe("hosted Coach model", () => {
  const answer = () => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "ok" } }] }));
  it("calls the OpenAI-compatible endpoint with the server key", async () => {
    const calls: { url: string; body: Record<string, unknown>; auth: string | null }[] = [];
    const config = hostedCoach("u-endpoint", env)!;
    await createCoachModel(config, async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)), auth: new Headers(init?.headers).get("authorization") });
      return answer();
    }).complete({ messages: [{ role: "user", content: "hi" }] });
    expect(calls[0]).toMatchObject({ url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", auth: "Bearer server-key", body: { model: "gemini-3.5-flash-lite", reasoning_effort: "low" } });
  });

  it("stops at the daily cap without calling the model, and renews the next UTC day", async () => {
    let calls = 0;
    let now = Date.parse("2026-12-14T23:00:00Z");
    const model = createCoachModel(hostedCoach("u-cap", { ...env, COACH_HOSTED_DAILY_CAP: "2" })!, async () => { calls++; return answer(); }, { now: () => now });
    const ask = () => model.complete({ messages: [{ role: "user", content: "hi" }] });
    await ask(); await ask();
    const over = await ask().catch((error: unknown) => error);
    expect(over).toBeInstanceOf(CoachModelError);
    expect(calls).toBe(2);
    // Build 37 cannot name "hosted": the client gets provider null and a rate_limited toast.
    expect(coachErrorDto(over as CoachModelError, "hosted")).toMatchObject({ code: "rate_limited", provider: null });
    now = Date.parse("2026-12-15T00:01:00Z");
    await ask();
    expect(calls).toBe(3);
  });

  it("does not blame the user's key when todalo's key fails", async () => {
    const model = createCoachModel(hostedCoach("u-key", env)!, async () => new Response("{}", { status: 401 }));
    const failed = await model.complete({ messages: [] }).then(() => { throw new Error("expected a failure"); }, (error: CoachModelError) => error);
    expect(coachErrorDto(failed)).toMatchObject({ code: "refused", provider: null });
    expect(failed.message).toContain("Todalo's AI is unavailable");
  });
});
