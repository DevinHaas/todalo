import { invoke, isTauri } from "@tauri-apps/api/core";
import { queryOptions } from "@tanstack/react-query";
import type { LevelDto, ProgressDto } from "../../../packages/server/src/progress";
import { AccountTransportError, nativeAccountError } from "./errors";
import { localZone } from "./seasons";

export type { BadgeDefinition, BadgeDto, DayState, LevelDto, ProgressDto, Rarity } from "../../../packages/server/src/progress";
export { BADGES, RARITIES, badgeById, levelFloor, levelFor } from "../../../packages/server/src/progress";

/** Level, streak and badges (GET /api/v1/progress, or the native `progress` command). */
async function fetchProgress(fetcher: typeof fetch = fetch): Promise<ProgressDto> {
  const zone = localZone();
  if (isTauri()) {
    try { return await invoke<ProgressDto>("progress", { timeZone: zone }); }
    catch (error) { throw nativeAccountError(error); }
  }
  let response: Response;
  try { response = await fetcher(`/api/v1/progress?timeZone=${encodeURIComponent(zone)}`, { credentials: "same-origin", cache: "no-store" }); }
  catch { throw new AccountTransportError("CONNECTION_FAILED"); }
  if (response.status === 401) throw new AccountTransportError("UNAUTHENTICATED");
  if (!response.ok) throw new AccountTransportError("TASKS_UNAVAILABLE");
  try { return await response.json() as ProgressDto; }
  catch { throw new AccountTransportError("INVALID_RESPONSE"); }
}

export const progressKeys = { all: (userId: string) => ["user", userId, "progress"] as const };
export const progressQuery = (userId: string) => queryOptions({ queryKey: progressKeys.all(userId), queryFn: () => fetchProgress(), staleTime: 30_000 });

// ---------- Celebrations ----------

/** What this device already celebrated: earned badge IDs, the level, and the XP then (absent on older records). */
interface Seen { badges: string[]; level: number; xp?: number }
/** A level reached since the last look. `before`: the XP at that look, where the level-up bar starts; null when unknown. */
export type LevelUp = LevelDto & { before: number | null };
const seenKey = (userId: string) => `todalo:progress-seen:${userId}`;

/** Tells the account this level's level-up showed, so other devices skip it (the server keeps the highest). */
export async function markLevelSeen(level: number, fetcher: typeof fetch = fetch) {
  if (isTauri()) { await invoke("level_seen", { level }); return; }
  const response = await fetcher("/api/v1/progress/level-seen", {
    method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ level }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/**
 * The badges and level reached since the last look. The level counts the account's (progress.levelSeen,
 * from any device) and this device's, so one level-up shows once per account. `levelSeen`: the level to
 * report to the server, when it is behind. The first look only records (nothing to celebrate for
 * history), so a new device never replays old wins.
 * ponytail: two devices reading in the same moment can both show it; badges stay per device.
 */
export function newWins(userId: string, progress: ProgressDto, storage: Pick<Storage, "getItem" | "setItem"> = localStorage) {
  const earned = progress.badges.filter(badge => badge.earnedAt).map(badge => badge.id);
  let seen: Seen | null = null;
  try { seen = JSON.parse(storage.getItem(seenKey(userId)) ?? "null"); } catch { /* corrupt: treat as first look */ }
  const server = progress.levelSeen ?? null;
  const shown = Math.max(seen?.level ?? 0, server ?? 0);
  // The highest level celebrated, not the current one: an Undo takes the XP back, and redoing
  // it must not replay the same level-up. Badges likewise stay known once celebrated.
  // `before` is this device's XP, unless another device celebrated since (then it's unknown).
  const levelUp = (seen || server !== null) && progress.level.level > shown
    ? { ...progress.level, before: seen && seen.level >= (server ?? 0) ? seen.xp ?? null : null } satisfies LevelUp : null;
  const kept = seen && seen.level > progress.level.level ? seen : { level: progress.level.level, xp: progress.level.xp };
  storage.setItem(seenKey(userId), JSON.stringify({ badges: [...new Set([...(seen?.badges ?? []), ...earned])], level: kept.level, xp: kept.xp } satisfies Seen));
  // Absent from an older server: nothing to report to.
  const levelSeen = server !== null && kept.level > server ? kept.level : null;
  if (!seen) return { badges: [], levelUp, levelSeen };
  const known = new Set(seen.badges);
  return { badges: earned.filter(id => !known.has(id)), levelUp, levelSeen };
}
