import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appBuild, releases, showWhatsNew } from "./releases";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// `bun run release:check` runs this file before every App Store build (tauri.appstore.conf.json).
describe("release check", () => {
  const pkg = JSON.parse(read("../package.json")).version as string;
  const tauri = JSON.parse(read("../src-tauri/tauri.conf.json")).version as string;
  const cargo = read("../src-tauri/Cargo.toml").match(/^version\s*=\s*"([^"]+)"/m)?.[1];

  it("package.json, tauri.conf.json and Cargo.toml agree on the version", () => {
    expect(tauri).toBe(pkg);
    expect(cargo).toBe(pkg);
  });

  it("the newest releases.ts entry is the build being shipped (write its notes before bumping bundleVersion)", () => {
    expect(Number.isInteger(appBuild)).toBe(true);
    expect(releases[0]?.build).toBe(appBuild);
  });

  it("releases are newest first, each with highlights", () => {
    for (let index = 1; index < releases.length; index++) expect(releases[index - 1]!.build).toBeGreaterThan(releases[index]!.build);
    for (const release of releases) expect(release.highlights.length).toBeGreaterThan(0);
  });
});

describe("What's new after an update", () => {
  it("stays quiet on a first-ever run", () => expect(showWhatsNew(43, null)).toBe(false));
  it("stays quiet when the build was already seen", () => expect(showWhatsNew(43, "43")).toBe(false));
  it("opens when the running build is newer", () => {
    expect(showWhatsNew(44, "43")).toBe(true);
    expect(showWhatsNew(100, "99")).toBe(true);
  });
  it("opens once for a version stored before builds were kept", () => expect(showWhatsNew(44, "0.1.0")).toBe(true));
  it("stays quiet after a downgrade", () => expect(showWhatsNew(42, "43")).toBe(false));
});
