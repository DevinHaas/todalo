import { describe, expect, it } from "vitest";
import { lensScale, stepSpring, stretchFor } from "./glass-lens";

describe("lensScale", () => {
  it("reads true at the rim and toward the middle, and looks outward in between", () => {
    // Nothing bent at the rim itself, so a line crossing it (the bar's edge) stays in one piece.
    expect(lensScale(0)).toBe(1);
    expect(lensScale(1)).toBeCloseTo(1, 2);
    expect(lensScale(0.5)).toBeLessThan(1.04);
    // iOS: the bar's edge, a sixth of the radius in from the rim, shows about 11% further out.
    expect(lensScale(0.18)).toBeGreaterThan(1.09);
    expect(lensScale(0.18)).toBeLessThan(1.13);
  });
  it("swells smoothly: rising from the rim to a peak a tenth of the way in, then falling", () => {
    const reach = (depth: number) => (lensScale(depth) - 1) * (1 - depth);
    expect(reach(0.05)).toBeGreaterThan(reach(0.01));
    expect(reach(0.11)).toBeGreaterThan(reach(0.05));
    expect(reach(0.11)).toBeGreaterThan(reach(0.3));
  });
});

describe("stepSpring", () => {
  it("stretches while moving, overshoots back past rest when stopped, then settles", () => {
    const state = { value: 0, velocity: 0 };
    for (let frame = 0; frame < 30; frame++) stepSpring(state, stretchFor(1.2), 16, 0.0009, 0.025);
    expect(state.value).toBeGreaterThan(0.05);
    let lowest = Infinity;
    for (let frame = 0; frame < 20; frame++) { stepSpring(state, 0, 16, 0.0009, 0.025); lowest = Math.min(lowest, state.value); }
    expect(lowest).toBeLessThan(0);
    for (let frame = 0; frame < 120; frame++) stepSpring(state, 0, 16, 0.0009, 0.025);
    expect(Math.abs(state.value)).toBeLessThan(0.002);
  });
  it("lifts past full size and back, like the CSS lens's overshoot", () => {
    const state = { value: 0, velocity: 0 };
    let highest = 0;
    for (let frame = 0; frame < 60; frame++) { stepSpring(state, 1, 16, 0.0012, 0.042); highest = Math.max(highest, state.value); }
    expect(highest).toBeGreaterThan(1.02);
    expect(highest).toBeLessThan(1.2);
    expect(state.value).toBeCloseTo(1, 2);
  });
});
