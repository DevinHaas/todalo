import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { clampSidebarWidth, loadSidebarWidth, saveSidebarWidth, SIDEBAR_WIDTH_KEY, SidebarResizer, sidebarWidthForKey } from "./sidebar-resizer";

const stored = (value: string | null) => ({ getItem: (key: string) => key === SIDEBAR_WIDTH_KEY ? value : null });

describe("sidebar width", () => {
  it("clamps to 12–28rem and 40% of the window, the minimum winning on tiny windows", () => {
    expect(clampSidebarWidth(4)).toBe(12);
    expect(clampSidebarWidth(40)).toBe(28);
    expect(clampSidebarWidth(20.3)).toBe(20.3125);
    expect(clampSidebarWidth(28, 50)).toBe(20);
    expect(clampSidebarWidth(16, 20)).toBe(12);
  });

  it("loads the device's width, falling back to 16rem", () => {
    expect(loadSidebarWidth(stored(null))).toBe(16);
    expect(loadSidebarWidth(stored("wide"))).toBe(16);
    expect(loadSidebarWidth(stored("20"))).toBe(20);
    expect(loadSidebarWidth(stored("99"))).toBe(28);
    expect(loadSidebarWidth({ getItem: () => { throw new Error("blocked"); } })).toBe(16);
  });

  it("saves the width", () => {
    const saved = new Map<string, string>();
    saveSidebarWidth(18.5, { setItem: (key, value) => saved.set(key, value) });
    expect(saved.get(SIDEBAR_WIDTH_KEY)).toBe("18.5");
  });

  it("steps a whole rem with the arrows and jumps to the ends with Home/End", () => {
    expect(sidebarWidthForKey("ArrowRight", 16)).toBe(17);
    expect(sidebarWidthForKey("ArrowLeft", 16)).toBe(15);
    expect(sidebarWidthForKey("ArrowLeft", 16.3)).toBe(16);
    expect(sidebarWidthForKey("ArrowRight", 16.3)).toBe(17);
    expect(sidebarWidthForKey("ArrowLeft", 12)).toBe(12);
    expect(sidebarWidthForKey("ArrowRight", 28)).toBe(28);
    expect(sidebarWidthForKey("Home", 20)).toBe(12);
    expect(sidebarWidthForKey("End", 20)).toBe(28);
    expect(sidebarWidthForKey("End", 20, 50)).toBe(20);
    expect(sidebarWidthForKey("a", 20)).toBeNull();
  });

  it("renders a focusable vertical separator", () => {
    const html = renderToStaticMarkup(createElement(SidebarResizer));
    for (const attr of ['role="separator"', 'aria-orientation="vertical"', 'aria-label="Resize sidebar"', 'tabindex="0"',
      'aria-valuenow="16"', 'aria-valuemin="12"', 'aria-valuemax="28"']) expect(html).toContain(attr);
    expect(html).not.toContain("data-tauri-drag-region");
  });
});
