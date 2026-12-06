import { describe, expect, it } from "vitest";
import { deriveProgress } from "../../../packages/server/src/progress";
import { newWins } from "./progress";

const memory = () => { const store = new Map<string, string>(); return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }; };
const zone = "UTC", now = new Date("2026-12-02T12:00:00Z");
const tasks = (count: number) => Array.from({ length: count }, (_, at) => ({ kind: "task" as const, detail: null, at: new Date(now.getTime() - (count - at) * 60_000) }));

describe("newWins", () => {
  it("records history on the first look, then celebrates only what is new", () => {
    const storage = memory();
    expect(newWins("u", deriveProgress(tasks(1), zone, now), storage)).toEqual({ badges: [], levelUp: null });
    const wins = newWins("u", deriveProgress(tasks(10), zone, now), storage);
    expect(wins.badges).toEqual(["ten-down", "busy-bee"]);
    expect(wins.levelUp).toMatchObject({ level: 2, before: 10 });
    expect(newWins("u", deriveProgress(tasks(10), zone, now), storage)).toEqual({ badges: [], levelUp: null });
  });
});

describe("flameState", async () => {
  const { flameState } = await import("./progress-flame");
  it("is unlit until today counts, then grows with the streak", () => {
    expect(flameState({ current: 12, today: false })).toBe("unlit");
    expect(flameState({ current: 1, today: true })).toBe("lit");
    expect(flameState({ current: 7, today: true })).toBe("hot");
    expect(flameState({ current: 30, today: true })).toBe("gold");
  });
});
