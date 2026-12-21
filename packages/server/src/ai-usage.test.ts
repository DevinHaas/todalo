import { describe, expect, it } from "vitest";
import { chatUsageTokens, geminiUsageTokens, hostedCostChf } from "./ai-usage";

describe("hosted AI usage", () => {
  it("prices each unit in CHF", () => {
    // 6k in, 3k out on Flash-Lite: (6000 × 0.30 + 3000 × 2.50) / 1M USD × 0.8
    expect(hostedCostChf("gemini-3.5-flash-lite", { inputTokens: 6000, outputTokens: 3000 })).toBeCloseTo(0.00744, 5);
    expect(hostedCostChf("unknown-model", { inputTokens: 6000, outputTokens: 3000 })).toBeCloseTo(0.00744, 5);
    expect(hostedCostChf("scribe_v2_realtime", { seconds: 3600 })).toBeCloseTo(0.312, 5);
    expect(hostedCostChf("eleven_v4_turbo", { characters: 1000 })).toBeCloseTo(0.032, 5);
  });
  it("counts thinking tokens as output", () => {
    expect(chatUsageTokens({ prompt_tokens: 100, completion_tokens: 20, total_tokens: 150 })).toEqual({ inputTokens: 100, outputTokens: 50 });
    expect(chatUsageTokens({ prompt_tokens: 100, completion_tokens: 20 })).toEqual({ inputTokens: 100, outputTokens: 20 });
    expect(geminiUsageTokens({ promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 30 })).toEqual({ inputTokens: 100, outputTokens: 50 });
    expect(chatUsageTokens(undefined)).toBeNull();
    expect(geminiUsageTokens({})).toBeNull();
  });
});
