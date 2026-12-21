// Hosted AI usage: one PostHog event ("hosted_ai_usage") per call todalo pays for.
// Calls on the user's own key cost us nothing and are never sent. The PostHog
// "AI usage vs allowance" dashboard sums these per user and month against the
// plan's allowance, to see how many users stay under it and how many go over.
// Nothing is enforced here: this only measures.
import { eq } from "drizzle-orm";

export type HostedFeature = "coach" | "ramble" | "speech_to_text" | "voice";
export type HostedUnits = { inputTokens: number; outputTokens: number } | { seconds: number } | { characters: number };

/** Our monthly hosted-AI cost allowance per user, in CHF (docs/research/ai-allowance-economics-2026-12-09.md). */
export const HOSTED_ALLOWANCE_CHF = { pro: 2, trial: 2, lifetime: 3 } as const;

const USD_TO_CHF = 0.8;
// ponytail: list prices from the 12-09 analysis (third-party pages, not checked against the vendors'
// own); a model missing here is priced as Flash-Lite. Update when a provider changes its prices.
const TOKEN_USD: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3 / 1e6, output: 2.5 / 1e6 },
  "gemini-3.8-flash": { input: 0.75 / 1e6, output: 3.75 / 1e6 },
};
const SECOND_USD = 0.39 / 3600; // ElevenLabs Scribe v2 Realtime
const CHARACTER_USD = 0.04 / 1000; // ElevenLabs Eleven v4 Turbo

/** What one hosted call cost us, in CHF. */
export function hostedCostChf(model: string, units: HostedUnits): number {
  if ("seconds" in units) return units.seconds * SECOND_USD * USD_TO_CHF;
  if ("characters" in units) return units.characters * CHARACTER_USD * USD_TO_CHF;
  const price = TOKEN_USD[model] ?? TOKEN_USD["gemini-3.5-flash-lite"];
  return (units.inputTokens * price.input + units.outputTokens * price.output) * USD_TO_CHF;
}

/**
 * Tokens from an OpenAI-style `usage`. Output is total minus prompt, so thinking
 * tokens (billed as output, and left out of completion_tokens by some hosts) count.
 */
export function chatUsageTokens(usage: unknown): { inputTokens: number; outputTokens: number } | null {
  const { prompt_tokens: input, completion_tokens: completion, total_tokens: total } = (usage ?? {}) as Record<string, unknown>;
  if (typeof input !== "number") return null;
  const output = typeof total === "number" ? total - input : typeof completion === "number" ? completion : 0;
  return { inputTokens: input, outputTokens: Math.max(0, output) };
}

/** Tokens from a Gemini `usageMetadata`; thoughts are billed as output. */
export function geminiUsageTokens(usage: unknown): { inputTokens: number; outputTokens: number } | null {
  const { promptTokenCount: input, candidatesTokenCount: output, thoughtsTokenCount: thoughts } = (usage ?? {}) as Record<string, unknown>;
  if (typeof input !== "number") return null;
  return { inputTokens: input, outputTokens: (typeof output === "number" ? output : 0) + (typeof thoughts === "number" ? thoughts : 0) };
}

/**
 * Sends one hosted call to PostHog, without waiting and without ever throwing.
 * Off without a key (development, tests). distinct_id is the account id,
 * the same one the app identifies with, so events join the user's person.
 */
export function recordHostedUsage(userId: string, feature: HostedFeature, model: string, units: HostedUnits | null, env: Record<string, string | undefined> = process.env) {
  // The app's own project key (public by design); VITE_POSTHOG_KEY when it is also a runtime variable.
  const key = env.POSTHOG_KEY || env.VITE_POSTHOG_KEY;
  if (!key || !units) return;
  void (async () => {
    // Loaded here, not at the top: the token helpers above stay importable where no database is configured (tests).
    const [{ db }, { userSettings }] = await Promise.all([import("@todalo/db"), import("@todalo/db/schema")]);
    const [settings] = await db.select({ plan: userSettings.plan, trialEndsAt: userSettings.trialEndsAt }).from(userSettings).where(eq(userSettings.userId, userId));
    const stored = settings?.plan ?? "free";
    const plan = stored === "free" && settings?.trialEndsAt && settings.trialEndsAt > new Date() ? "trial" : stored;
    const response = await fetch(`${env.POSTHOG_HOST ?? "https://eu.i.posthog.com"}/i/v0/e/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: key, event: "hosted_ai_usage", distinct_id: userId, timestamp: new Date().toISOString(),
        properties: {
          feature, model, plan, ...units,
          cost_chf: hostedCostChf(model, units),
          allowance_chf: plan in HOSTED_ALLOWANCE_CHF ? HOSTED_ALLOWANCE_CHF[plan as keyof typeof HOSTED_ALLOWANCE_CHF] : 0,
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  })().catch((error) => console.warn(`ai usage: ${feature} not recorded: ${(error as Error)?.message}`));
}
