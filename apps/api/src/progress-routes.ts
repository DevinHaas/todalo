import { Elysia } from "elysia";
import { deriveProgress, type ProgressEvent } from "@todalo/server/progress";
import { zoneOrUtc } from "./season-routes";

export interface ProgressStore {
  verify(headers: Headers): Promise<string | null>;
  events(userId: string): Promise<ProgressEvent[]>;
  now?: () => Date;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;

/** Level, streak and badges, derived in the time zone the client sends (?timeZone=). */
export function createProgressRoutes(store: ProgressStore) {
  const now = store.now ?? (() => new Date());
  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .get("/progress", async ({ request, status }) => {
      const userId = await store.verify(request.headers);
      if (!userId) return status(401, UNAUTHENTICATED);
      const zone = zoneOrUtc(new URL(request.url).searchParams.get("timeZone"));
      return deriveProgress(await store.events(userId), zone, now());
    });
}
