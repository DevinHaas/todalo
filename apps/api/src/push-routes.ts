import { Elysia } from "elysia";
import { pushInput, pushRemoval, type PushConfigDto, type PushSubscriptionInput } from "@todalo/server/push";
import { writeUser } from "./project-routes";
import { zoneOrUtc } from "./season-routes";

export interface PushStore {
  verify(headers: Headers): Promise<string | null>;
  allowedOrigins: ReadonlySet<string>;
  /** Null while Web Push (VAPID) is not configured. */
  vapidPublicKey: string | null;
  /** Whether APNs is configured. */
  apns: boolean;
  /** Upserts on the endpoint or token, moving it to `userId`. */
  save(userId: string, subscription: PushSubscriptionInput): Promise<void>;
  /** Deletes the caller's subscription with this endpoint or token, if any. */
  remove(userId: string, endpoint: string): Promise<void>;
}

const UNAUTHENTICATED = { code: "UNAUTHENTICATED", message: "Please sign in again." } as const;
const FORBIDDEN = { code: "FORBIDDEN_ORIGIN", message: "This request was not sent by todalo." } as const;
const INVALID = { code: "INVALID_INPUT", message: "Check your entry and try again." } as const;
const NOT_CONFIGURED = { code: "PUSH_NOT_CONFIGURED", message: "Notifications are not available here." } as const;
const noContent = () => new Response(null, { status: 204 });

/** Where nudges reach a device while todalo is closed (nudge-scheduler.ts sends them). */
export function createPushRoutes(store: PushStore) {
  return new Elysia({ prefix: "/api/v1" })
    .onAfterHandle(({ set }) => { set.headers["cache-control"] = "no-store"; })
    .onError(({ code, status }) => code === "PARSE" ? status(400, INVALID) : undefined)
    .get("/push/config", (): PushConfigDto => ({ vapidPublicKey: store.vapidPublicKey }))
    .put("/push", async ({ request, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = pushInput.safeParse(body);
      if (!input.success) return status(400, INVALID);
      // Saved without a sender, the client would count on push and nudges would go nowhere.
      if (!(input.data.kind === "web" ? store.vapidPublicKey : store.apns)) return status(404, NOT_CONFIGURED);
      await store.save(userId, { ...input.data, timeZone: zoneOrUtc(input.data.timeZone) });
      return noContent();
    })
    .delete("/push", async ({ request, body, status }) => {
      const userId = await writeUser(store, request);
      if (userId === "forbidden") return status(403, FORBIDDEN);
      if (!userId) return status(401, UNAUTHENTICATED);
      const input = pushRemoval.safeParse(body);
      if (!input.success) return status(400, INVALID);
      await store.remove(userId, "endpoint" in input.data ? input.data.endpoint : input.data.token);
      return noContent();
    });
}
