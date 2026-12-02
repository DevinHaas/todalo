import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Every #[tauri::command] in lib.rs must also be in build.rs's app manifest and
// capabilities/default.json, or IPC rejects it at runtime ("not allowed by ACL").
const read = (path: string) => readFileSync(new URL(`../src-tauri/${path}`, import.meta.url), "utf8");
const names = (block: string | undefined) => new Set((block ?? "").match(/\w+(?=\s*,|\s*$)/g) ?? []);

describe("native IPC allowlist", () => {
  it("allows every registered command", () => {
    const handlers = names(read("src/lib.rs").match(/generate_handler!\[([^\]]*)\]/)?.[1]?.replace(/\/\/.*$/gm, "").replace(/\w+::/g, ""));
    const manifest = new Set(read("build.rs").match(/commands\(&\[([^\]]*)\]/)?.[1]?.match(/"(\w+)"/g)?.map(name => name.slice(1, -1)));
    const allowed = new Set((JSON.parse(read("capabilities/default.json")).permissions as unknown[])
      .filter((p): p is string => typeof p === "string" && p.startsWith("allow-")).map(p => p.slice(6).replaceAll("-", "_")));
    expect(handlers.size).toBeGreaterThan(100);
    expect([...handlers].filter(name => !manifest.has(name))).toEqual([]);
    expect([...manifest].filter(name => !allowed.has(name))).toEqual([]);
  });
});
