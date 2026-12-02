import { describe, expect, it } from "vitest";
import { LOGO, sproutOptions, sproutStrokes, type SproutMood, type SproutPose } from "./sprout-strokes";

const pose = (mood: SproutMood): SproutPose => ({ mood, since: 0, poke: -9, gaze: { x: 0, y: 0 }, seed: 0, still: false });
const moods: SproutMood[] = ["idle", "listen", "think", "speak", "act", "done"];

describe("sproutStrokes", () => {
  it("keeps the same strokes in every mood and size, so one mood can morph into the next", () => {
    for (const px of [16, 32, 96]) {
      const opt = sproutOptions(px);
      const counts = moods.flatMap(mood => [0.3, 2.1, 5.7].map(t => sproutStrokes(pose(mood), opt, t).length));
      expect(new Set(counts).size).toBe(1);
      expect(counts[0]).toBe(LOGO.length * 3 + 6);
    }
  });

  it("shows two pupils while idle and closed lids when done", () => {
    const opt = sproutOptions(16);
    const pupils = (mood: SproutMood) => sproutStrokes({ ...pose(mood), still: true }, opt, 0.3).filter(stroke => stroke.ink && stroke.o > 0);
    expect(pupils("idle").map(stroke => stroke.b - stroke.a)).toEqual([expect.closeTo(0.01), expect.closeTo(0.01)]);
    expect(pupils("done").slice(0, 2).every(stroke => stroke.b - stroke.a > 5)).toBe(true);
  });
});
