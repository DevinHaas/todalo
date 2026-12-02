import { Elysia } from "elysia";
import { localParts, type DayContext } from "@todalo/server/drafts";
import type { StatusInputs } from "@todalo/server/goal-status";
import { DAILY_NUDGES, idleDay, inQuietHours, localInstant, missedCheckIn, missedTasks, pickNudges, ritualsReady, statusDrops, weekdayOf, type NudgeDto, type NudgesDto } from "@todalo/server/nudges";
import { checkInPeriod, eveningReviewPeriod, weeklyReviewPeriod, type RitualKind, type RunStatus } from "@todalo/server/ritual-dto";
import type { StoredRitualSettings } from "@todalo/server/rituals";
import type { SeasonGoalRecord, SeasonRecord } from "@todalo/server/season-dto";
import { seasonProgress } from "@todalo/server/season-days";
import { writeUser } from "./project-routes";
import { zoneOrUtc } from "./season-routes";

/** What evaluateNudges reads and records. */
export interface NudgeSource {
  settings(userId: string): Promise<StoredRitualSettings>;
  runStatus(userId: string, kind: RitualKind, period: string): Promise<RunStatus | null>;
  season(userId: string): Promise<{ season: SeasonRecord; goals: SeasonGoalRecord[] } | null>;
  statusInputs(userId: string, season: { startDate: string; lengthDays: number }): Promise<StatusInputs>;
  /** `due`: only tasks due in [from, to) are needed. */
  dayContext(userId: string, due?: { from: Date; to: Date }): Promise<DayContext>;
  /** How many went out on `day`, and which of `keys` were ever sent. */
  sent(userId: string, day: string, keys: string[]): Promise<{ today: number; sent: ReadonlySet<string> }>;
  /** Records the nudges; returns the keys this call recorded. */
  claim(userId: string, day: string, nudges: NudgeDto[]): Promise<string[]>;
  /** Whether a task other than `exclude` was completed at or after `since`. */
  completedSince(userId: string, since: Date, exclude: string[]): Promise<boolean>;
}

export interface NudgeStore extends NudgeSource {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  now?: () => Date;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;

/**
 * The accountability notifications due for `userId` at `at` on `zone`'s clock
 * (nudges.ts), recorded so each goes out once across devices and server push;
 * returns the ones this call claimed. Cheap when there is nothing to do:
 * triggers off, quiet hours or the day's cap reached return at once.
 * `rituals`: also the rituals whose time came (ritualReady), outside the cap
 * and quiet hours; only when they can be pushed (an open app shows its own).
 */
export async function evaluateNudges(store: NudgeSource, userId: string, zone: string, at: Date, { rituals = false } = {}): Promise<NudgeDto[]> {
  const { day: today, time } = localParts(at, zone);
  const { settings, workReminder, taskIds } = await store.settings(userId);
  const ready: NudgeDto[] = [];
  if (rituals && settings.notify) {
    const status = (kind: RitualKind, period: string) => store.runStatus(userId, kind, period).then(value => ({ period, status: value }));
    ready.push(...ritualsReady({
      settings,
      checkIn: await status("checkIn", checkInPeriod(today)),
      eveningReview: await status("eveningReview", eveningReviewPeriod(today)),
      weeklyReview: await status("weeklyReview", weeklyReviewPeriod(today)),
    }, time, weekdayOf(today)));
  }
  const { nudges } = settings;
  const nudging = (nudges.statusDrop || nudges.missedTask || nudges.missedCheckIn || workReminder.enabled) && !inQuietHours(time, nudges)
    && (await store.sent(userId, today, [])).today < DAILY_NUDGES;

  const candidates: NudgeDto[] = [];
  const current = nudging && (nudges.statusDrop || nudges.missedTask) ? await store.season(userId) : null;
  if (current && seasonProgress(current.season.startDate, current.season.lengthDays, today).phase === "running") {
    if (nudges.statusDrop) {
      // Primary goals first: the nudges are about them.
      const goals = current.goals.filter(goal => !goal.archivedAt).sort((a, b) => Number(b.tier === "primary") - Number(a.tier === "primary"));
      candidates.push(...statusDrops({ season: current.season, today, now: at, zone, goals, inputs: await store.statusInputs(userId, current.season) }));
    }
    // A day either side covers the user's local today in any zone.
    const due = { from: new Date(at.getTime() - 86_400_000), to: new Date(at.getTime() + 86_400_000) };
    if (nudges.missedTask) candidates.push(...missedTasks({ context: await store.dayContext(userId, due), today, now: at, zone }));
  }
  if (nudging && nudges.missedCheckIn && settings.checkIn.enabled) {
    candidates.push(...missedCheckIn({ checkIn: settings.checkIn, status: await store.runStatus(userId, "checkIn", checkInPeriod(today)), today, time }));
  }
  if (nudging && workReminder.enabled && time >= workReminder.time) {
    const ritualItems = [taskIds.checkIn, taskIds.eveningReview].filter((id): id is string => id !== null);
    const completedToday = await store.completedSince(userId, localInstant(today, "00:00", zone), ritualItems);
    candidates.push(...idleDay({ workReminder, completedToday, today, time }));
  }
  if (!candidates.length && !ready.length) return [];
  const { today: count, sent } = await store.sent(userId, today, [...ready, ...candidates].map(nudge => nudge.key));
  // ponytail: two devices claiming different nudges at the same moment can pass the cap by one; a per-day lock if that ever matters.
  const picked = [...ready.filter(nudge => !sent.has(nudge.key)), ...pickNudges(candidates, sent, count)];
  const claimed = new Set(await store.claim(userId, today, picked));
  return picked.filter(nudge => claimed.has(nudge.key));
}

/**
 * Legacy (goals ticket 27): POST /nudges?timeZone= hands out the nudges due
 * now (evaluateNudges); a POST because it claims them. Only old builds (Mac
 * build 5) still poll it; current clients get them from nudge-scheduler.ts
 * as `event: nudge` on the live stream or by push.
 */
export function createNudgeRoutes(store: NudgeStore) {
  const now = store.now ?? (() => new Date());

  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .post("/nudges", async ({ request, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const zone = zoneOrUtc(new URL(request.url).searchParams.get("timeZone"));
      return { nudges: await evaluateNudges(store, userId, zone, now()) } satisfies NudgesDto;
    });
}
