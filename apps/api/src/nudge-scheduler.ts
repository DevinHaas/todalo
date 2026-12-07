import { localParts } from "@todalo/server/drafts";
import { nextNudgeAt, type NudgeDto } from "@todalo/server/nudges";
import type { PushDevice, PushMessage, Send } from "@todalo/server/push";
import { checkInPeriod } from "@todalo/server/ritual-dto";
import { seasonProgress } from "@todalo/server/season-days";
import { evaluateNudges, type NudgeSource } from "./nudge-routes";

export interface NudgeSchedulerDeps {
  store: NudgeSource;
  /** nudge_schedule: the earliest next_at, who is due, and each user's zone and next_at. */
  earliest(): Promise<Date | null>;
  due(at: Date): Promise<{ userId: string; timeZone: string }[]>;
  entry(userId: string): Promise<{ timeZone: string; nextAt: Date | null } | null>;
  setZone(userId: string, timeZone: string): Promise<void>;
  setNext(userId: string, at: Date | null): Promise<void>;
  subscriptions(userId: string): Promise<(PushDevice & { id: string })[]>;
  /** The zone of the user's most recently saved push subscription, if any. */
  pushZone(userId: string): Promise<string | null>;
  removeSubscription(id: string): Promise<void>;
  /** Null while that kind is not configured: its devices don't count as a way to reach the user. */
  web: Send | null;
  apns: { send: Send; close(): void } | null;
  /** The user's streams opened with ?timeZone= (live.ts). */
  hasStream(userId: string): boolean;
  publishNudge(userId: string, nudge: NudgeDto): void;
  now?: () => Date;
  debounceMs?: number;
}

/** The landing page's tiles (apps/web/public/landing/tiles), one per kind of notification. */
const images: Record<NudgeDto["kind"] | NonNullable<NudgeDto["ritual"]>, string> = {
  checkIn: "lake", eveningReview: "moon", weeklyReview: "pine",
  missedCheckIn: "forest", idleDay: "ripple", statusDrop: "stones", missedTask: "waves", ritualReady: "lake",
};

/** Where tapping a nudge leads, and its picture. */
export function nudgeMessage(nudge: NudgeDto): PushMessage {
  const url = nudge.kind === "missedTask" ? `/tasks/${encodeURIComponent(nudge.taskId ?? "")}`
    : nudge.kind === "statusDrop" ? `/goals/${encodeURIComponent(nudge.goalId ?? "")}`
    : nudge.kind === "idleDay" ? "/today"
    : `/today?ritual=${nudge.ritual ?? "checkIn"}`;
  return { title: nudge.title, body: nudge.body, url, tag: nudge.key, image: images[nudge.kind === "ritualReady" ? nudge.ritual ?? "checkIn" : nudge.kind] };
}

/**
 * One run's reads (one user at one instant), loaded once for evaluateNudges and nextFor:
 * one set of arguments each, but runStatus per ritual and period.
 */
function once(store: NudgeSource): NudgeSource {
  const memo = new Map<string, Promise<unknown>>();
  const cached = <A extends unknown[], R>(name: string, load: (...args: A) => Promise<R>, key = (..._: A) => name) =>
    (...args: A) => { const id = key(...args); return (memo.get(id) ?? memo.set(id, load(...args)).get(id)) as Promise<R>; };
  return {
    ...store, settings: cached("settings", store.settings), season: cached("season", store.season), dayContext: cached("dayContext", store.dayContext),
    runStatus: cached("runStatus", store.runStatus, (_, kind, period) => `runStatus:${kind}:${period}`),
  };
}

/** Users looked at together, at most. */
const POOL = 6;
/** The longest the timer sleeps, should a next_at change behind its back. */
const SAFETY_MS = 6 * 3600_000;
/** A user (or the table) that failed is tried again this much later. */
const RETRY_MS = 15 * 60_000;
const log = (id: string, error: unknown) =>
  console.error("Nudge scheduler failed", id, String(error instanceof Error ? error.message : error).slice(0, 200));

/**
 * Nudges without polling: one timer, armed at the earliest next_at
 * (nextNudgeAt), wakes for the users due then; reschedule(userId) looks again
 * after their data changes. A user is evaluated only with somewhere to send
 * to (a push subscription or a ?timeZone= stream); otherwise next_at is
 * cleared until they connect. A nudge claimed whose sends all fail is lost.
 *
 * ponytail: one in-process timer, debounce and pool, like live.ts: a single
 * API process. Past one instance, elect a leader with a Postgres advisory lock
 * and fan reschedules to it with LISTEN/NOTIFY, or move to BullMQ/Redis
 * delayed jobs. One zone per user: devices in different zones take turns as
 * they register push; per-device schedules if that matters.
 */
export function createNudgeScheduler(deps: NudgeSchedulerDeps) {
  const now = () => (deps.now ?? (() => new Date()))().getTime();
  const debounceMs = deps.debounceMs ?? 25_000;
  const sender = (device: PushDevice) => device.kind === "web" ? deps.web : deps.apns?.send ?? null;
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let armedAt = Infinity;
  let firing = false;
  // APNs opens one HTTP/2 session per burst of sends; closed once nothing runs.
  let active = 0;
  let slots = POOL;
  const waiting: (() => void)[] = [];
  /** Runs `work` once one of POOL slots is free (a freed slot passes straight to the next in line). */
  async function pooled(work: () => Promise<void>) {
    if (slots) slots--; else await new Promise<void>(resolve => waiting.push(resolve));
    try { await work(); } finally { const next = waiting.shift(); if (next) next(); else slots++; }
  }
  async function session(work: () => Promise<void>) {
    active++;
    try { await work(); } finally { if (--active === 0) deps.apns?.close(); }
  }

  function armAt(at: number) {
    clearTimeout(timer);
    armedAt = at;
    timer = setTimeout(() => void fire(), Math.max(0, at - now()));
  }
  /** From the table, never later than a wake already pending. */
  async function arm() {
    let at = now() + SAFETY_MS;
    try { const next = await deps.earliest(); if (next) at = Math.min(at, next.getTime()); }
    catch (error) { log("all", error); at = now() + RETRY_MS; }
    armAt(Math.min(at, armedAt));
  }

  async function fire() {
    if (firing) return; // the running batch re-arms when done
    firing = true;
    armedAt = Infinity;
    await session(async () => {
      try { await Promise.all((await deps.due(new Date(now()))).map(({ userId, timeZone }) => pooled(() => run(userId, timeZone)))); }
      catch (error) { log("all", error); }
    });
    firing = false;
    await arm();
  }

  async function nextFor(store: NudgeSource, userId: string, zone: string, at: Date, pushes: boolean) {
    const { settings, workReminder } = await store.settings(userId);
    const { nudges, checkIn } = settings;
    const today = localParts(at, zone).day;
    const current = nudges.statusDrop || nudges.missedTask ? await store.season(userId) : null;
    const running = current && seasonProgress(current.season.startDate, current.season.lengthDays, today).phase === "running";
    return nextNudgeAt({
      nudges, checkIn, zone, now: at, season: current?.season ?? null, workReminder, rituals: pushes ? settings : null,
      checkInStatus: nudges.missedCheckIn && checkIn.enabled ? await store.runStatus(userId, "checkIn", checkInPeriod(today)) : null,
      context: nudges.missedTask && running ? await store.dayContext(userId) : null,
    });
  }

  /** Sends what is due now, then stores and arms when to look next. */
  async function run(userId: string, zone: string) {
    const at = new Date(now());
    let next: Date | null = null;
    try {
      let devices = (await deps.subscriptions(userId)).filter(sender);
      const streaming = deps.hasStream(userId);
      if (devices.length || streaming) {
        const reads = once(deps.store);
        // Rituals go by push only: an open app notifies its own (ritual-screens useRitualNotifications).
        for (const nudge of await evaluateNudges(reads, userId, zone, at, { rituals: devices.length > 0 })) {
          if (streaming && nudge.kind !== "ritualReady") deps.publishNudge(userId, nudge);
          const message = nudgeMessage(nudge), kept: typeof devices = [];
          for (const device of devices) {
            if (await sender(device)!(device, message) === "gone") await deps.removeSubscription(device.id);
            else kept.push(device);
          }
          devices = kept;
        }
        next = await nextFor(reads, userId, zone, at, devices.length > 0);
      }
    } catch (error) {
      log(userId, error);
      next = new Date(at.getTime() + RETRY_MS);
    }
    try {
      await deps.setNext(userId, next);
      if (next && next.getTime() < armedAt) armAt(next.getTime());
    } catch (error) { log(userId, error); }
  }

  /** The user's data changed: look again shortly (one run per user per window), so a write's status drop shows up. */
  function reschedule(userId: string) {
    if (pending.has(userId)) return;
    pending.set(userId, setTimeout(() => {
      pending.delete(userId);
      void session(() => pooled(async () => {
        try { const entry = await deps.entry(userId); if (entry) await run(userId, entry.timeZone); }
        catch (error) { log(userId, error); }
      }));
    }, debounceMs));
  }

  /** Stores the zone when it changed and looks again then, or when asked, or when nothing is scheduled. */
  async function place(userId: string, timeZone: string, look: boolean) {
    const entry = await deps.entry(userId);
    if (entry?.timeZone !== timeZone) await deps.setZone(userId, timeZone);
    else if (entry.nextAt && !look) return;
    reschedule(userId);
  }

  return {
    /** On boot: arm from the table. */
    start: arm,
    reschedule,
    /**
     * A stream opened with ?timeZone=. A push registration's zone wins over it,
     * and an unchanged one already scheduled is left alone (every stream
     * reconnects after a deploy).
     */
    streamOpened(userId: string, timeZone: string) {
      deps.pushZone(userId).then(zone => place(userId, zone ?? timeZone, false)).catch((error: unknown) => log(userId, error));
    },
    /** A push subscription saved: its zone, and a look (a new way to reach the user). */
    pushSaved(userId: string, timeZone: string) {
      place(userId, timeZone, true).catch((error: unknown) => log(userId, error));
    },
    stop() { clearTimeout(timer); for (const wait of pending.values()) clearTimeout(wait); pending.clear(); },
  };
}
