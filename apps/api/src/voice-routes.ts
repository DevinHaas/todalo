import { Elysia } from "elysia";
import { z } from "zod";
import { CoachModelError, coachProviderInfo, type CoachConfig, type CoachModel } from "@todalo/server/coach";
import { parseReviewTurn, reviewTurnInput, reviewTurnMessages, reviewTurnSchema, type ReviewTurnDto } from "@todalo/server/coach-review-voice";
import { withPatterns, type PatternRecord } from "@todalo/server/coach-patterns";
import { CoachSecretError } from "@todalo/server/coach-secret";
import type { VoiceSettings } from "@todalo/server/voice-store";
import type { KeyCheck, VoiceList, VoiceOption } from "./elevenlabs";
import { writeUser } from "./project-routes";

export interface VoiceStore {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  provider(userId: string): Promise<CoachConfig | null>;
  model(config: CoachConfig): CoachModel;
  patterns?(userId: string): Promise<PatternRecord[]>;
  /** The user's own ElevenLabs key and voice. */
  settings(userId: string): Promise<VoiceSettings>;
  /** Seals the key; throws CoachSecretError without COACH_SECRET_KEY. */
  saveSettings(userId: string, change: { apiKey?: string | null; voiceId: string | null }): Promise<void>;
  /** Whether this server has its own key (Sprout speaks for users without one). */
  serverKey: boolean;
  /** The speech provider's response (audio/mpeg body on success); the user's key when set. */
  speak(text: string, own: VoiceSettings, signal: AbortSignal): Promise<Response>;
  /** Counts speech spoken on this server's key toward the user's hosted usage (ai-usage). */
  meterSpeech?(userId: string, characters: number): void;
  /** The paying account's voices: the user's own key, else this server's (Pro, Lifetime). */
  voices(own: VoiceSettings, signal: AbortSignal): Promise<VoiceList>;
  /** A voice's free preview clip (MP3), or null. */
  preview(own: VoiceSettings, voiceId: string, signal: AbortSignal): Promise<Response | null>;
  /** What the user's own key may do (elevenKeyCheck), null when unknown. */
  checkKey?(apiKey: string, signal: AbortSignal): Promise<KeyCheck | null>;
}

/** GET /voice/voices: the voices to pick from, or why there are none. */
export interface VoicesDto { voices: VoiceOption[]; message?: string }

/** GET/PUT /voice/settings. The key never comes back, only its last four characters and what it may do. */
export interface VoiceSettingsDto { keyHint: string | null; voiceId: string | null; serverVoice: boolean; keyCheck: KeyCheck | null }

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const NO_PROVIDER = { code: "NO_PROVIDER", message: "Connect an AI provider first." } as const;
const NO_VOICE = { code: "VOICE_UNAVAILABLE", message: "Sprout's voice is not available right now." } as const;
const KEY_REFUSED = { code: "VOICE_KEY_REFUSED", message: "ElevenLabs refused your key. Check its credits and that it may use Text to Speech." } as const;
const NO_SECRET = { code: "NO_SECRET", message: "This server cannot store keys yet." } as const;

// ponytail: one line per request, capped; add a per-user quota if voice leaves the experiment.
const speakInput = z.strictObject({ text: z.string().trim().min(1).max(600) });
const settingsInput = z.strictObject({
  /** A new key, null to remove it, absent to keep it. */
  apiKey: z.string().trim().min(8).max(200).regex(/^\S+$/).nullable().optional(),
  voiceId: z.string().trim().regex(/^[A-Za-z0-9]{1,64}$/).nullable(),
});

/**
 * Voice review experiment. POST /voice/speak streams Sprout's line as MP3
 * (Eleven v4 Turbo; the key stays here). POST /coach/review-turn is one
 * spoken turn of the Evening review's Better/Stop steps (a follow-up
 * question or a confirmation, with the step's notes). Neither writes.
 */
export function createVoiceRoutes(store: VoiceStore) {
  const user = async (request: Request) => writeUser(store, request);
  const dto = async (userId: string, signal: AbortSignal): Promise<VoiceSettingsDto> => {
    const own = await store.settings(userId);
    const keyCheck = own.apiKey && store.checkKey ? await store.checkKey(own.apiKey, signal) : null;
    return { keyHint: own.keyLast4, voiceId: own.voiceId, serverVoice: store.serverKey && own.hosted, keyCheck };
  };
  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    .get("/voice/settings", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      return dto(userId, request.signal);
    })
    .put("/voice/settings", async ({ request, body, status }) => {
      const userId = await user(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = settingsInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      try { await store.saveSettings(userId, input.data); }
      catch (error) { if (error instanceof CoachSecretError) return status(503, NO_SECRET); throw error; }
      return dto(userId, request.signal);
    })
    .get("/voice/voices", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const own = await store.settings(userId);
      const list = await store.voices(own, request.signal);
      if ("voices" in list) return list satisfies VoicesDto;
      const message = list.error === "permission"
        ? own.apiKey ? "Your ElevenLabs key can't list voices. In ElevenLabs › API keys, give it Voices: Read access." : "todalo's ElevenLabs key can't list voices yet (it needs Voices: Read)."
        : list.error === "no-key" ? "Add your ElevenLabs key to pick a voice." : "Couldn't load the voices. Try again.";
      return { voices: [], message } satisfies VoicesDto;
    })
    .get("/voice/voices/:id/preview", async ({ request, params, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      if (!/^[A-Za-z0-9]{1,64}$/.test(params.id)) return status(400, INVALID);
      const clip = await store.preview(await store.settings(userId), params.id, request.signal);
      if (!clip?.body) return status(404, NO_VOICE);
      return new Response(clip.body, { headers: { "content-type": "audio/mpeg", "cache-control": "private, max-age=86400" } });
    })
    .post("/voice/speak", async ({ request, body, status }) => {
      const userId = await user(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = speakInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      const own = await store.settings(userId);
      let upstream: Response;
      try { upstream = await store.speak(input.data.text, own, request.signal); }
      catch { return status(502, NO_VOICE); }
      if (!upstream.ok || !upstream.body) {
        // Logged without the account's details; the client shows the text instead.
        console.warn("voice: speech provider failed", upstream.status, own.apiKey ? "(user key)" : "(server key)");
        return status(502, own.apiKey && upstream.status >= 400 && upstream.status < 500 ? KEY_REFUSED : NO_VOICE);
      }
      if (!own.apiKey) store.meterSpeech?.(userId, input.data.text.length);
      return new Response(upstream.body, { headers: { "content-type": "audio/mpeg", "cache-control": "no-store" } });
    })
    .post("/coach/review-turn", async ({ request, body, status }) => {
      const userId = await user(request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = reviewTurnInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      const saved = await store.provider(userId);
      if (!saved) return status(404, NO_PROVIDER);
      const failed = (message: string) => ({ reply: "", notes: input.data.notes, followUp: false, message }) satisfies ReviewTurnDto;
      if (coachProviderInfo[saved.provider].needsKey && !saved.apiKey) return failed("Enter your API key again in Settings › Coach.");
      const patterns = await store.patterns?.(userId) ?? [];
      try {
        const content = await store.model(saved).complete({ messages: withPatterns(reviewTurnMessages(input.data), patterns), schema: reviewTurnSchema }, request.signal);
        return parseReviewTurn(content, input.data) satisfies ReviewTurnDto;
      } catch (error) {
        if (error instanceof CoachModelError) return failed(error.message);
        if (error instanceof Error && error.name === "AbortError") return failed("Sprout took too long. Try again.");
        throw error;
      }
    });
}
