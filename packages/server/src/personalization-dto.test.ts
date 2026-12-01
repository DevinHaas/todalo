import { describe, expect, it } from "vitest";
import { CUSTOM_CSS_MAX_LENGTH, WALLPAPER_MAX_LENGTH, defaultPersonalization, personalizationInput, readPersonalization } from "./personalization-dto";

const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
const doc = (patch: object = {}, design: object = {}) => ({ ...defaultPersonalization, ...patch, design: { ...defaultPersonalization.design, ...design } });
const ok = (value: unknown) => personalizationInput.safeParse(value).success;

describe("personalization document (the trust boundary)", () => {
  it("loads a document saved before font, corners, borders, glass, wallpaper and custom CSS existed, as today's look", () => {
    const old = { version: 1, design: { mode: "dark", colors: ["#a8c3a0"], intensity: 40, grain: 10, accent: null }, sidebar: { order: ["today"], hidden: [] } };
    expect(readPersonalization(old)).toEqual({
      ...old, wallpaper: null, customCss: null,
      design: { ...old.design, font: "system", corners: "soft", borders: "subtle", borderColor: null, glass: 0, background: "color" },
    });
  });

  it("gives older documents the image background only when they have a wallpaper, and keeps a chosen one", () => {
    const { background: _, ...design } = defaultPersonalization.design;
    expect(readPersonalization({ ...defaultPersonalization, design, wallpaper: jpeg }).design.background).toBe("image");
    expect(readPersonalization({ ...defaultPersonalization, design }).design.background).toBe("color");
    // Colours chosen over a stored picture: both stay, the choice wins.
    expect(readPersonalization(doc({ wallpaper: jpeg }, { background: "color" })).design.background).toBe("color");
    expect(ok(doc({}, { background: "video" }))).toBe(false);
  });

  it("accepts the new fields and lowercases the border colour", () => {
    const parsed = personalizationInput.parse(doc({ wallpaper: jpeg }, { font: "jetbrains-mono", corners: "sharp", borders: "strong", borderColor: "#8F8458", glass: 55 }));
    expect(parsed.design.borderColor).toBe("#8f8458");
    expect(parsed.wallpaper).toBe(jpeg);
  });

  it("refuses fonts, shapes and numbers outside the curated set", () => {
    expect(ok(doc({}, { font: "Comic Sans" }))).toBe(false);
    expect(ok(doc({}, { corners: "squircle" }))).toBe(false);
    expect(ok(doc({}, { borders: "thick" }))).toBe(false);
    expect(ok(doc({}, { borderColor: "red" }))).toBe(false);
    for (const glass of [-1, 101, 12.5]) expect(ok(doc({}, { glass }))).toBe(false);
  });

  it("only takes a wallpaper as a base64 JPEG, WebP or PNG data URL under the cap", () => {
    expect(ok(doc({ wallpaper: "data:image/webp;base64,UklGRg==" }))).toBe(true);
    expect(ok(doc({ wallpaper: "data:image/png;base64,iVBORw0KGgo=" }))).toBe(true);
    for (const wallpaper of [
      "https://example.com/a.jpg", // a remote image: a request on every load
      "data:image/svg+xml;base64,PHN2Zz4=", // SVG can carry script and remote references
      "data:text/html;base64,PGgxPg==",
      'data:image/jpeg;base64,AAAA") } body { background: url("https://evil.example/x', // breaks out of url("…")
      "data:image/jpeg,raw",
      `data:image/jpeg;base64,${"A".repeat(WALLPAPER_MAX_LENGTH)}`,
    ]) expect(ok(doc({ wallpaper }))).toBe(false);
  });

  it("keeps custom CSS as text with an on/off switch, up to 64 K characters", () => {
    const css = ":root { --color-brand: #6b5c1f; }";
    expect(personalizationInput.parse(doc({ customCss: { css, enabled: false } })).customCss).toEqual({ css, enabled: false });
    expect(personalizationInput.parse(doc({ customCss: null })).customCss).toBeNull();
    expect(ok(doc({ customCss: { css: "a".repeat(CUSTOM_CSS_MAX_LENGTH), enabled: true } }))).toBe(true);
    for (const customCss of [
      { css: "a".repeat(CUSTOM_CSS_MAX_LENGTH + 1), enabled: true },
      { css, enabled: "yes" },
      { css },
      { css, enabled: true, url: "https://example.com/theme.css" },
      css,
    ]) expect(ok(doc({ customCss }))).toBe(false);
  });
});
