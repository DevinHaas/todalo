import { describe, expect, it } from "vitest";
import { effectivePlan, trialEligible } from "./plans";

const member = { number: 1, since: "2026-12-01", founding: false, foundersLeft: 0, plan: "free" as const, enforced: true, trialEndsAt: null, trialOfferAt: null };

describe("trial offer eligibility", () => {
  it("offers the trial to a Free account that never started one", () => {
    expect(trialEligible(member)).toBe(true);
  });
  it("never offers it twice, to paid plans, or before the membership is known", () => {
    expect(trialEligible({ ...member, trialEndsAt: "2026-01-01T00:00:00.000Z" })).toBe(false);
    expect(trialEligible({ ...member, plan: "pro" })).toBe(false);
    expect(trialEligible({ ...member, plan: "lifetime" })).toBe(false);
    expect(trialEligible(undefined)).toBe(false);
  });
});

describe("effective plan during the trial", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  it("is Pro until the trial ends, then Free again; paid plans stay as they are", () => {
    expect(effectivePlan("free", new Date("2026-12-20T00:00:00Z"), now)).toBe("pro");
    expect(effectivePlan("free", new Date("2026-12-01T00:00:00Z"), now)).toBe("free");
    expect(effectivePlan("free", null, now)).toBe("free");
    expect(effectivePlan("lifetime", new Date("2026-12-20T00:00:00Z"), now)).toBe("lifetime");
  });
});
