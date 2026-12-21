import { describe, expect, it } from "vitest";
import type { CoachMessage } from "@todalo/server/coach";
import { createVoiceRoutes } from "./voice-routes";

let spoken: { text: string; key: string | null; voiceId: string | null }[] = [];
const saved = new Map<string, { apiKey: string | null; voiceId: string | null }>();
let prompts: CoachMessage[][] = [];
let upstreamStatus = 200;

const app = createVoiceRoutes({
  verify: async (headers) => headers.get("authorization")?.replace("Bearer ", "") ?? null,
  allowedOrigins: new Set(["http://localhost:1420"]),
  provider: async (userId) => userId === "alice" ? { provider: "openrouter", model: "m", baseUrl: null, apiKey: "sk-or-test" } : null,
  model: () => ({ complete: async ({ messages }) => { prompts.push(messages); return JSON.stringify({ reply: "[softly] When does it start?", followUp: true, notes: ["Scrolling in bed"] }); } }),
  settings: async (userId) => { const own = saved.get(userId); return { apiKey: own?.apiKey ?? null, keyLast4: own?.apiKey?.slice(-4) ?? null, voiceId: own?.voiceId ?? null, hosted: true }; },
  saveSettings: async (userId, change) => { saved.set(userId, { apiKey: change.apiKey === undefined ? saved.get(userId)?.apiKey ?? null : change.apiKey, voiceId: change.voiceId }); },
  serverKey: true,
  voices: async ({ apiKey }) => apiKey === "sk_no_voices_read" ? { error: "permission" } : { voices: [{ id: "abcVoice9", name: "Calm", traits: ["female", "british"], mine: apiKey !== null }] },
  preview: async (_key, voiceId) => voiceId === "abcVoice9" ? new Response(new Uint8Array([0xff, 0xf3])) : null,
  checkKey: async (apiKey) => ({ valid: true, speechToText: true, textToSpeech: true, voicesRead: !apiKey.includes("no_voices") }),
  speak: async (text, own) => { spoken.push({ text, key: own.apiKey, voiceId: own.voiceId }); return new Response(upstreamStatus === 200 ? new Uint8Array([0xff, 0xf3]) : "nope", { status: upstreamStatus }); },
});

const post = (path: string, body: unknown, user: string | null = "alice", method = "POST") => app.handle(new Request(`http://localhost${path}`, {
  method, body: JSON.stringify(body),
  headers: { "content-type": "application/json", ...user && { authorization: `Bearer ${user}` } },
}));

describe("voice routes", () => {
  it("streams Sprout's line as MP3 and hides provider failures", async () => {
    spoken = []; upstreamStatus = 200;
    const ok = await post("/api/v1/voice/speak", { text: "[warmly] Hey." });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("audio/mpeg");
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xf3]));
    expect(spoken).toEqual([{ text: "[warmly] Hey.", key: null, voiceId: null }]);
    upstreamStatus = 401;
    expect((await post("/api/v1/voice/speak", { text: "Hey" })).status).toBe(502);
  });

  it("refuses signed-out, cross-origin and oversized requests", async () => {
    expect((await post("/api/v1/voice/speak", { text: "Hey" }, null)).status).toBe(403);
    expect((await post("/api/v1/voice/speak", { text: "x".repeat(601) })).status).toBe(400);
    expect((await post("/api/v1/voice/speak", { text: "Hey", extra: 1 })).status).toBe(400);
  });

  it("answers a review turn with the Coach's follow-up and notes", async () => {
    prompts = [];
    const response = await post("/api/v1/coach/review-turn", { step: "stop", mood: 1, notes: [], turns: [], said: "I scroll too much" });
    expect(await response.json()).toEqual({ reply: "[softly] When does it start?", followUp: true, notes: ["Scrolling in bed"] });
    expect(prompts[0]!.at(-1)!.content).toBe("I scroll too much");
    expect((await post("/api/v1/coach/review-turn", { step: "stop", mood: 1, notes: [], turns: [], said: "x" }, "bob")).status).toBe(404);
  });

  it("speaks with the user's own key and voice, never returns the key, and names a refused key", async () => {
    spoken = []; upstreamStatus = 200; saved.clear();
    const put = await post("/api/v1/voice/settings", { apiKey: "sk_users_own_key_1234", voiceId: "abcVoice9" }, "carol", "PUT");
    expect(await put.json()).toEqual({ keyHint: "1234", voiceId: "abcVoice9", serverVoice: true, keyCheck: { valid: true, speechToText: true, textToSpeech: true, voicesRead: true } });
    await post("/api/v1/voice/speak", { text: "Hey" }, "carol");
    expect(spoken).toEqual([{ text: "Hey", key: "sk_users_own_key_1234", voiceId: "abcVoice9" }]);
    // A voice change keeps the key; null removes it.
    await post("/api/v1/voice/settings", { voiceId: null }, "carol", "PUT");
    expect(saved.get("carol")).toEqual({ apiKey: "sk_users_own_key_1234", voiceId: null });
    upstreamStatus = 401;
    expect(await (await post("/api/v1/voice/speak", { text: "Hey" }, "carol")).json()).toMatchObject({ code: "VOICE_KEY_REFUSED" });
    await post("/api/v1/voice/settings", { apiKey: null, voiceId: null }, "carol", "PUT");
    expect(await (await post("/api/v1/voice/speak", { text: "Hey" }, "carol")).json()).toMatchObject({ code: "VOICE_UNAVAILABLE" });
    expect((await post("/api/v1/voice/settings", { voiceId: "../x" }, "carol", "PUT")).status).toBe(400);
  });

  it("lists the paying account's voices, explains a key without Voices: Read, and proxies previews", async () => {
    saved.clear();
    expect(await (await app.handle(new Request("http://localhost/api/v1/voice/voices", { headers: { authorization: "Bearer dave" } }))).json())
      .toEqual({ voices: [{ id: "abcVoice9", name: "Calm", traits: ["female", "british"], mine: false }] });
    saved.set("dave", { apiKey: "sk_no_voices_read", voiceId: null });
    const refused = await (await app.handle(new Request("http://localhost/api/v1/voice/voices", { headers: { authorization: "Bearer dave" } }))).json();
    expect(refused).toMatchObject({ voices: [], message: expect.stringContaining("Voices: Read") });
    const clip = await app.handle(new Request("http://localhost/api/v1/voice/voices/abcVoice9/preview", { headers: { authorization: "Bearer dave" } }));
    expect(clip.headers.get("content-type")).toBe("audio/mpeg");
    expect((await app.handle(new Request("http://localhost/api/v1/voice/voices/missing1/preview", { headers: { authorization: "Bearer dave" } }))).status).toBe(404);
    expect((await app.handle(new Request("http://localhost/api/v1/voice/voices/abcVoice9/preview"))).status).toBe(401);
  });
});
