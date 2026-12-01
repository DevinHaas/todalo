import { describe, expect, it } from "vitest";
import { CoachModelError } from "./coach";
import { parseReviewTurn, reviewTurnMessages, REVIEW_TURN_LIMIT, type ReviewTurnInput } from "./coach-review-voice";

const input = (turns = 0): ReviewTurnInput => ({
  step: "stop", mood: 1, notes: ["Phone in bed"], said: "I keep scrolling",
  turns: Array.from({ length: turns }, (_, i) => ({ sprout: `[curious] Question ${i}?`, user: `Answer ${i}` })),
});

describe("parseReviewTurn", () => {
  it("keeps tags in the reply, dedupes and trims notes", () => {
    const turn = parseReviewTurn(JSON.stringify({ reply: "[softly] When does it start?", followUp: true, notes: ["Phone in bed.", "phone in bed", "Scrolling after 23:00"] }), input());
    expect(turn).toEqual({ reply: "[softly] When does it start?", followUp: true, notes: ["Phone in bed", "Scrolling after 23:00"] });
  });

  it("stops asking at the turn limit and keeps the old notes when none come back", () => {
    const turn = parseReviewTurn(JSON.stringify({ reply: "[warmly] Got it.", followUp: true, notes: [] }), input(REVIEW_TURN_LIMIT - 1));
    expect(turn.followUp).toBe(false);
    expect(turn.notes).toEqual(["Phone in bed"]);
  });

  it("rejects an empty or malformed answer", () => {
    expect(() => parseReviewTurn("nope", input())).toThrow(CoachModelError);
    expect(() => parseReviewTurn(JSON.stringify({ reply: " ", followUp: false, notes: [] }), input())).toThrow(CoachModelError);
  });

  it("sends earlier turns in order, the new words last", () => {
    const messages = reviewTurnMessages(input(1));
    expect(messages.slice(2).map(m => m.role)).toEqual(["user", "assistant", "user"]);
    expect(messages.at(-1)!.content).toBe("I keep scrolling");
    expect(messages[1]!.content).toContain("unpleasant");
  });
});
