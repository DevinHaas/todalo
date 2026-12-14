import { Elysia } from "elysia";
import { deriveProgress, type ProgressEvent } from "@todalo/server/progress";
import { zoneOrUtc } from "./season-routes";
import { writeUser } from "./project-routes";

export interface ProgressStore {
  verify(headers: Headers): Promise<string | null>;
  /** Browser origins allowed to write with an ambient cookie session (CSRF). */
  allowedOrigins: ReadonlySet<string>;
  events(userId: string): Promise<ProgressEvent[]>;
  /** The highest level celebrated on any device; the first read stores `current`. */
  levelSeen(userId: string, current: number): Promise<number>;
  /** Keeps the greater of the stored and given level. */
  markLevelSeen(userId: string, level: number): Promise<void>;
  now?: () => Date;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;

/** Level, streak and badges, derived in the time zone the client sends (?timeZone=). */
export function createProgressRoutes(store: ProgressStore) {
  const now = store.now ?? (() => new Date());
  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    .get("/progress", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const zone = zoneOrUtc(new URL(request.url).searchParams.get("timeZone"));
      const progress = deriveProgress(await store.events(userId), zone, now());
      return { ...progress, levelSeen: await store.levelSeen(userId, progress.level.level) };
    })
    // A device showed this level's level-up: the others skip it. Never lowers the stored level.
    .post("/progress/level-seen", async ({ request, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const level = (body as { level?: unknown } | null)?.level;
      if (!Number.isInteger(level) || (level as number) < 1 || (level as number) > 10_000) return status(400, INVALID);
      await store.markLevelSeen(userId, level as number);
      return { ok: true };
    });
}
