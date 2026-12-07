import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NudgeDto } from "@todalo/server/nudges";
import type { PushDevice, PushMessage, PushResult } from "@todalo/server/push";
import { defaultRitualSettings } from "@todalo/server/ritual-dto";
import type { NudgeSource } from "./nudge-routes";
import { createNudgeScheduler, nudgeMessage, type NudgeSchedulerDeps } from "./nudge-scheduler";

// Sun 22 Feb 2026, no season: only the 09:00 Check-in can nudge, from 11:00 (its grace end).
const realImmediate = setImmediate;
const settle = () => new Promise(resolve => realImmediate(resolve));
const at = (time: string, day = "2026-02-22") => new Date(`${day}T${time}:00Z`);
let checkIn: { enabled: boolean; time: string };
let notify: boolean;
let schedule: Map<string, { timeZone: string; nextAt: Date | null }>;
let log: { userId: string; key: string }[];
let reads: string[];
let sent: { endpoint: string; tag: string }[];
let streamed: { userId: string; key: string }[];
let removed: string[];
let closed: number;
let pushZones: Map<string, string>;
let zoneWrites: string[];
let scheduler: ReturnType<typeof createNudgeScheduler>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  checkIn = { enabled: true, time: "09:00" };
  notify = false;
  schedule = new Map();
  log = []; reads = []; sent = []; streamed = []; removed = []; closed = 0;
  pushZones = new Map();
  zoneWrites = [];
});
afterEach(() => { scheduler?.stop(); vi.useRealTimers(); vi.restoreAllMocks(); });

const store: NudgeSource = {
  settings: async (userId) => { reads.push(userId); return { settings: { ...defaultRitualSettings, checkIn, notify }, workReminder: { enabled: false, time: "14:00" }, taskIds: { checkIn: null, eveningReview: null } }; },
  runStatus: async () => null,
  season: async () => null,
  statusInputs: async () => { throw new Error("no season"); },
  dayContext: async () => { throw new Error("no season"); },
  completedSince: async () => false,
  sent: async (userId, _day, keys) => ({ today: log.filter(row => row.userId === userId).length, sent: new Set(log.filter(row => row.userId === userId && keys.includes(row.key)).map(row => row.key)) }),
  claim: async (userId, _day, nudges) => nudges.flatMap(nudge => {
    if (log.some(row => row.userId === userId && row.key === nudge.key)) return [];
    log.push({ userId, key: nudge.key });
    return [nudge.key];
  }),
};
const device = (id: string, kind: PushDevice["kind"]): PushDevice & { id: string } => ({ id, kind, endpoint: id, p256dh: null, auth: null, environment: null });
const devices: Record<string, (PushDevice & { id: string })[]> = {
  alice: [device("w-ok", "web"), device("w-gone", "web"), device("a-ok", "apns")],
  dave: [device("w-dave", "web")],
};
const streams = new Set(["bob", "erin"]);
const send = async (target: PushDevice, message: PushMessage): Promise<PushResult> => { sent.push({ endpoint: target.endpoint, tag: message.tag }); return target.endpoint === "w-gone" ? "gone" : "ok"; };

const start = async (overrides: Partial<NudgeSchedulerDeps> = {}) => {
  scheduler = createNudgeScheduler({
    store,
    earliest: async () => { const times = [...schedule.values()].flatMap(row => row.nextAt ? [row.nextAt.getTime()] : []); return times.length ? new Date(Math.min(...times)) : null; },
    due: async (now) => [...schedule].filter(([, row]) => row.nextAt && row.nextAt <= now).map(([userId, row]) => ({ userId, timeZone: row.timeZone })),
    entry: async (userId) => schedule.get(userId) ?? null,
    setZone: async (userId, timeZone) => { zoneWrites.push(userId); schedule.set(userId, { nextAt: null, ...schedule.get(userId), timeZone }); },
    setNext: async (userId, nextAt) => { const row = schedule.get(userId); if (row) row.nextAt = nextAt; },
    subscriptions: async (userId) => { if (userId === "broken") throw new Error("database down"); return (devices[userId] ?? []).filter(item => !removed.includes(item.id)); },
    pushZone: async (userId) => pushZones.get(userId) ?? null,
    removeSubscription: async (id) => { removed.push(id); },
    web: send,
    apns: { send, close: () => { closed++; } },
    hasStream: (userId) => streams.has(userId),
    publishNudge: (userId, nudge) => { streamed.push({ userId, key: nudge.key }); },
    ...overrides,
  });
  await scheduler.start();
};
/** Moves the fake clock to `time` and lets the scheduler's async work finish. */
const until = async (time: Date) => { await vi.advanceTimersByTimeAsync(time.getTime() - Date.now()); await settle(); };

describe("nudge scheduler", () => {
  it("sleeps until the earliest next_at, then sends to the due users' devices and streams", async () => {
    vi.setSystemTime(at("10:00"));
    for (const userId of ["alice", "bob", "carol", "broken"]) schedule.set(userId, { timeZone: "UTC", nextAt: at("11:00") });
    schedule.set("dave", { timeZone: "UTC", nextAt: at("15:00") });
    await start();
    await until(at("10:59"));
    expect(reads).toEqual([]);

    await until(at("11:00"));
    expect(sent).toEqual([{ endpoint: "w-ok", tag: "checkin:2026-02-22" }, { endpoint: "w-gone", tag: "checkin:2026-02-22" }, { endpoint: "a-ok", tag: "checkin:2026-02-22" }]);
    expect(streamed).toEqual([{ userId: "bob", key: "checkin:2026-02-22" }]);
    expect(removed).toEqual(["w-gone"]);
    expect(closed).toBe(1);
    // Carol has nowhere to get it: nothing claimed, nothing read, no next look.
    expect(log.map(row => row.userId)).toEqual(["alice", "bob"]);
    expect(reads).not.toContain("carol");
    expect(schedule.get("carol")!.nextAt).toBeNull();
    // Alice and Bob next: tomorrow's Check-in. A failing user is retried in 15 minutes.
    expect(schedule.get("alice")!.nextAt).toEqual(at("11:00", "2026-02-23"));
    expect(schedule.get("broken")!.nextAt).toEqual(at("11:15"));

    sent = [];
    await until(at("14:59"));
    expect(sent).toEqual([]);
    await until(at("15:00"));
    expect(sent).toEqual([{ endpoint: "w-dave", tag: "checkin:2026-02-22" }]);
  });

  it("pushes a ritual at its time to devices only: an open app notifies its own", async () => {
    vi.setSystemTime(at("08:00"));
    notify = true;
    schedule.set("alice", { timeZone: "UTC", nextAt: at("09:00") });
    schedule.set("bob", { timeZone: "UTC", nextAt: at("09:00") });
    await start();
    await until(at("09:00"));
    // The Check-in held today is recorded under yesterday (checkInPeriod).
    expect(sent).toEqual(["w-ok", "w-gone", "a-ok"].map(endpoint => ({ endpoint, tag: "ready:checkIn:2026-02-21" })));
    expect(streamed).toEqual([]);
    expect(log.map(row => row.userId)).toEqual(["alice"]);
    // Next: the missed Check-in at 11:00 for both; bob has no device, so no ritual push tomorrow either.
    expect(schedule.get("alice")!.nextAt).toEqual(at("11:00"));
    expect(schedule.get("bob")!.nextAt).toEqual(at("11:00"));
    await until(at("11:00"));
    vi.setSystemTime(at("11:01"));
    expect(schedule.get("alice")!.nextAt).toEqual(at("09:00", "2026-02-23"));
    expect(schedule.get("bob")!.nextAt).toEqual(at("11:00", "2026-02-23"));
  });

  it("reschedule looks once per user per window and sends what a change made due", async () => {
    vi.setSystemTime(at("12:00"));
    schedule.set("alice", { timeZone: "UTC", nextAt: at("11:00", "2026-02-23") });
    await start();
    scheduler.reschedule("alice");
    scheduler.reschedule("alice");
    await until(new Date(Date.now() + 10_000));
    scheduler.reschedule("alice");
    expect(reads).toEqual([]);
    await until(new Date(Date.now() + 15_000));
    expect(reads).toEqual(["alice"]); // one run: evaluation and next_at share the reads
    expect(sent.map(item => item.endpoint)).toEqual(["w-ok", "w-gone", "a-ok"]);
    scheduler.reschedule("alice");
    await until(new Date(Date.now() + 25_000));
    expect(reads).toHaveLength(2);
    expect(sent).toHaveLength(3); // already claimed
  });

  it("re-arms when a recomputed next_at is earlier than the wake it sleeps towards", async () => {
    vi.setSystemTime(at("08:00"));
    checkIn = { enabled: false, time: "09:00" };
    schedule.set("alice", { timeZone: "UTC", nextAt: null });
    await start(); // nothing scheduled: the 6-hour safety wake
    checkIn = { enabled: true, time: "09:00" };
    scheduler.reschedule("alice");
    await until(new Date(Date.now() + 25_000));
    expect(schedule.get("alice")!.nextAt).toEqual(at("11:00"));
    await until(at("10:59"));
    expect(sent).toEqual([]);
    await until(at("11:00"));
    expect(sent.map(item => item.endpoint)).toEqual(["w-ok", "w-gone", "a-ok"]);
  });

  it("a stream opened with a zone stores it and looks; a reconnect with nothing new is left alone", async () => {
    vi.setSystemTime(at("12:00")); // 13:00 in Zurich: the Check-in is missed there too
    await start();
    scheduler.streamOpened("erin", "Europe/Zurich");
    await until(new Date(Date.now() + 25_000));
    expect(schedule.get("erin")).toEqual({ timeZone: "Europe/Zurich", nextAt: at("10:00", "2026-02-23") });
    expect(streamed).toEqual([{ userId: "erin", key: "checkin:2026-02-22" }]);
    // After a deploy every stream reconnects: same zone, already scheduled, no write and no run.
    scheduler.streamOpened("erin", "Europe/Zurich");
    await until(new Date(Date.now() + 25_000));
    expect([zoneWrites, reads]).toEqual([["erin"], ["erin"]]);
    // A push registration's zone wins over a stream's.
    pushZones.set("erin", "Asia/Tokyo");
    scheduler.streamOpened("erin", "Europe/Zurich");
    await until(new Date(Date.now() + 25_000));
    expect(schedule.get("erin")!.timeZone).toBe("Asia/Tokyo");
    scheduler.pushSaved("erin", "America/New_York");
    await until(new Date(Date.now() + 25_000));
    expect(schedule.get("erin")!.timeZone).toBe("America/New_York");
    expect(reads).toHaveLength(3);
  });

  it("looks at users due together a few at a time", async () => {
    vi.setSystemTime(at("10:00"));
    const users = Array.from({ length: 20 }, (_, index) => `user${index}`);
    for (const userId of users) schedule.set(userId, { timeZone: "UTC", nextAt: at("11:00") });
    let inFlight = 0, most = 0;
    await start({
      subscriptions: async () => {
        most = Math.max(most, ++inFlight);
        await new Promise(resolve => setTimeout(resolve, 1000));
        inFlight--;
        return [device("w", "web")];
      },
    });
    await until(at("11:00"));
    await until(new Date(Date.now() + 10_000));
    expect(most).toBe(6);
    expect(new Set(log.map(row => row.userId))).toEqual(new Set(users));
  });

  it("links each nudge to where it is handled", () => {
    const nudge = (kind: NudgeDto["kind"], goalId: string | null, taskId: string | null): NudgeDto => ({ key: "k", kind, goalId, taskId, title: "t", body: "b" });
    expect(nudgeMessage(nudge("missedTask", "fit", "a/b c")).url).toBe("/tasks/a%2Fb%20c");
    expect(nudgeMessage(nudge("statusDrop", "g?1", null)).url).toBe("/goals/g%3F1");
    expect(nudgeMessage(nudge("missedCheckIn", null, null))).toEqual({ title: "t", body: "b", url: "/today?ritual=checkIn", tag: "k", image: "forest" });
    expect(nudgeMessage({ ...nudge("ritualReady", null, null), ritual: "eveningReview" }).url).toBe("/today?ritual=eveningReview");
    expect(nudgeMessage(nudge("idleDay", null, null)).url).toBe("/today");
    expect(nudgeMessage({ ...nudge("ritualReady", null, null), ritual: "eveningReview" }).image).toBe("moon");
  });
});
