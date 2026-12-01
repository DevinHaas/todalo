// Per-user change notifications behind the live stream (legacy calendar-sync-notify).
// Server-only. Publishers (the calendar webhook today; task writes in ticket 22)
// and the stream's subscribers must run in the same process.
import type { LiveTopic } from "./calendar-input";
import type { NudgeDto } from "./nudges";

// ponytail: in-memory, single-instance ceiling — swap for Redis/Postgres pub/sub
// before running more than one API process. Stashed on globalThis so it survives
// dev-mode module reloads (Next HMR, bun --watch).
function channel<T>(key: "todaloLiveSubscribers" | "todaloNudgeSubscribers") {
  const global = globalThis as unknown as Record<typeof key, Map<string, Set<(value: T) => void>> | undefined>;
  const subscribers = global[key] ??= new Map();
  return {
    subscribe(userId: string, listener: (value: T) => void) {
      let set = subscribers.get(userId);
      if (!set) subscribers.set(userId, set = new Set());
      set.add(listener);
      // Idempotent, and never drops a newer stream's set made after this one emptied.
      return () => { if (set.delete(listener) && !set.size && subscribers.get(userId) === set) subscribers.delete(userId); };
    },
    publish(userId: string, value: T) {
      for (const listener of subscribers.get(userId) ?? []) {
        // One closed or failing stream never stops delivery to the user's other devices.
        try { listener(value); } catch { /* the stream's own cancel unsubscribes it */ }
      }
    },
    has: (userId: string) => subscribers.has(userId),
  };
}

/**
 * A change frame (calendar-input.ts contract). A task write's frame also carries the tasks it
 * wrote or deleted, so other devices show them at once; they still pull the delta after it.
 */
export interface LiveChange { topic: LiveTopic; tasks?: unknown[]; deleted?: string[] }
const changes = channel<LiveChange>("todaloLiveSubscribers");
export const subscribe = changes.subscribe;
export const publish = (userId: string, change: LiveTopic | LiveChange) => changes.publish(userId, typeof change === "string" ? { topic: change } : change);

/** Nudges for the streams opened with ?timeZone= (ticket 27); old builds never subscribe. */
const nudges = channel<NudgeDto>("todaloNudgeSubscribers");
export const subscribeNudges = nudges.subscribe;
export const publishNudge = nudges.publish;
export const hasNudgeStream = nudges.has;
