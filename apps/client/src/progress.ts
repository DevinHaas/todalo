import { invoke, isTauri } from "@tauri-apps/api/core";
import { queryOptions, type QueryClient } from "@tanstack/react-query";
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

/** After anything that can earn XP (a completion, a ritual). */
export const refreshProgress = (cache: QueryClient, userId: string) => cache.invalidateQueries({ queryKey: progressKeys.all(userId) });

// ---------- Celebrations ----------

/** What this device already celebrated: earned badge IDs, the level, and the XP then (absent on older records). */
interface Seen { badges: string[]; level: number; xp?: number }
/** A level reached since the last look. `before`: the XP at that look, where the level-up bar starts; null when unknown. */
export type LevelUp = LevelDto & { before: number | null };
const seenKey = (userId: string) => `todalo:progress-seen:${userId}`;

/**
 * The badges and level reached since this device last looked. The first look only
 * records (nothing to celebrate for history), so a new device never replays old wins.
 */
export function newWins(userId: string, progress: ProgressDto, storage: Pick<Storage, "getItem" | "setItem"> = localStorage) {
  const earned = progress.badges.filter(badge => badge.earnedAt).map(badge => badge.id);
  let seen: Seen | null = null;
  try { seen = JSON.parse(storage.getItem(seenKey(userId)) ?? "null"); } catch { /* corrupt: treat as first look */ }
  storage.setItem(seenKey(userId), JSON.stringify({ badges: earned, level: progress.level.level, xp: progress.level.xp } satisfies Seen));
  if (!seen) return { badges: [], levelUp: null as LevelUp | null };
  const known = new Set(seen.badges);
  return { badges: earned.filter(id => !known.has(id)), levelUp: progress.level.level > seen.level ? { ...progress.level, before: seen.xp ?? null } satisfies LevelUp : null };
}
