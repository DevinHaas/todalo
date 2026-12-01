import { describe, expect, it } from "vitest";
import { SLIDE_NOTCHES, activeTab, nearestTab, slideNotch, slideOffset } from "./mobile-nav";

describe("the phone's tab bar", () => {
  it("lights the view's tab, and Browse for everything reached from it", () => {
    expect(activeTab("/today", false)).toBe(1);
    expect(activeTab("/upcoming", false)).toBe(2);
    expect(activeTab("/projects/abc", false)).toBe(3);
    expect(activeTab("/today", true)).toBe(3);
  });

  it("drops a dragged lens into the nearest tab, never past either end", () => {
    expect(nearestTab(-20, 90)).toBe(0);
    expect(nearestTab(44, 90)).toBe(0);
    expect(nearestTab(46, 90)).toBe(1);
    expect(nearestTab(400, 90)).toBe(3);
  });
});

describe("the + button's slide to the Coach", () => {
  it("follows the finger left to the end of the track, then only gives a little", () => {
    expect(slideOffset(-60, 128)).toBe(-60);
    expect(slideOffset(-128, 128)).toBe(-128);
    expect(slideOffset(-168, 128)).toBe(-138);
    expect(slideOffset(40, 128)).toBe(6);
  });
});

describe("the slide's haptic notches", () => {
  it("counts the notches passed, from none at rest to all of them at the end", () => {
    expect(slideNotch(0)).toBe(0);
    expect(slideNotch(0.12)).toBe(0);
    expect(slideNotch(0.125)).toBe(1);
    expect(slideNotch(0.99)).toBe(SLIDE_NOTCHES - 1);
    expect(slideNotch(1)).toBe(SLIDE_NOTCHES);
    expect(slideNotch(1.3)).toBe(SLIDE_NOTCHES);
  });
});
