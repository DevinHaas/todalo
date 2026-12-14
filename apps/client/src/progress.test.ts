import { describe, expect, it } from "vitest";
import { deriveProgress } from "../../../packages/server/src/progress";
import { newWins } from "./progress";

const memory = () => { const store = new Map<string, string>(); return { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }; };
const zone = "UTC", now = new Date("2026-12-02T12:00:00Z");
const tasks = (count: number) => Array.from({ length: count }, (_, at) => ({ kind: "task" as const, detail: null, at: new Date(now.getTime() - (count - at) * 60_000) }));

describe("newWins", () => {
  it("records history on the first look, then celebrates only what is new", () => {
    const storage = memory();
    expect(newWins("u", deriveProgress(tasks(1), zone, now), storage)).toEqual({ badges: [], levelUp: null, levelSeen: null });
    const wins = newWins("u", deriveProgress(tasks(10), zone, now), storage);
    expect(wins.badges).toEqual(["ten-down", "busy-bee"]);
    expect(wins.levelUp).toMatchObject({ level: 2, before: 10 });
    expect(newWins("u", deriveProgress(tasks(10), zone, now), storage)).toEqual({ badges: [], levelUp: null, levelSeen: null });
  });

  it("does not replay a level-up after an Undo takes the XP back and the task is done again", () => {
    const storage = memory();
    newWins("u", deriveProgress(tasks(1), zone, now), storage);
    expect(newWins("u", deriveProgress(tasks(10), zone, now), storage).levelUp).toMatchObject({ level: 2 });
    expect(newWins("u", deriveProgress(tasks(9), zone, now), storage)).toEqual({ badges: [], levelUp: null, levelSeen: null });
    expect(newWins("u", deriveProgress(tasks(10), zone, now), storage)).toEqual({ badges: [], levelUp: null, levelSeen: null });
  });

  it("shows a level-up once per account: another device that already showed it skips it", () => {
    const at = (count: number, levelSeen: number) => ({ ...deriveProgress(tasks(count), zone, now), levelSeen });
    const phone = memory(), mac = memory();
    newWins("u", at(1, 1), phone);
    newWins("u", at(1, 1), mac);
    // The phone reaches level 2 first: it celebrates and reports it.
    const first = newWins("u", at(10, 1), phone);
    expect(first.levelUp).toMatchObject({ level: 2, before: 10 });
    expect(first.levelSeen).toBe(2);
    // The Mac reads the account's level seen (2) and stays quiet.
    expect(newWins("u", at(10, 2), mac)).toEqual({ badges: expect.any(Array), levelUp: null, levelSeen: null });
  });

  it("celebrates on a fresh device when the account is behind, without a guessed start", () => {
    const wins = newWins("u", { ...deriveProgress(tasks(10), zone, now), levelSeen: 1 }, memory());
    expect(wins.levelUp).toMatchObject({ level: 2, before: null });
    expect(wins.levelSeen).toBe(2);
    expect(wins.badges).toEqual([]);
  });

  it("uploads this device's level when the account lags (a report that failed)", () => {
    const storage = memory();
    newWins("u", deriveProgress(tasks(1), zone, now), storage);
    newWins("u", deriveProgress(tasks(10), zone, now), storage);
    expect(newWins("u", { ...deriveProgress(tasks(10), zone, now), levelSeen: 1 }, storage)).toMatchObject({ levelUp: null, levelSeen: 2 });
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
