import { beforeEach, describe, expect, it, vi } from "vitest";
import { levelSeen, markLevelSeen } from "./progress-store";

const boundary = vi.hoisted(() => ({ rows: {} as Record<string, Record<string, unknown>[]> }));
vi.mock("@todalo/db", async () => {
  const { relationalBoundary } = await import("../../../apps/web/lib/testing/relational-boundary");
  return relationalBoundary(boundary);
});

beforeEach(() => { boundary.rows = { user_settings: [{ userId: "bob", levelSeen: null }] }; });

describe("level seen on any device", () => {
  it("first read stores the current level, so no backlog celebration", async () => {
    expect(await levelSeen("alice", 7)).toBe(7);
    expect(await levelSeen("bob", 3)).toBe(3);
    expect(await levelSeen("bob", 5)).toBe(3);
  });

  it("keeps GREATEST(old, new): never goes down", async () => {
    await markLevelSeen("bob", 4);
    await markLevelSeen("bob", 2);
    expect(await levelSeen("bob", 1)).toBe(4);
    await markLevelSeen("bob", 6);
    expect(await levelSeen("bob", 1)).toBe(6);
    expect(boundary.rows.user_settings.filter(row => row.userId === "bob")).toHaveLength(1);
  });
});
