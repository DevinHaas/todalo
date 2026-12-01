// Push subscriptions: where a user's nudges go while todalo is closed.
import { and, desc, eq, notInArray } from "drizzle-orm";
import { db } from "@todalo/db";
import { pushSubscriptions } from "@todalo/db/schema";
import type { PushSubscriptionInput } from "./push";

/** The job sends to each device in turn, so one account can't hold more. */
export const MAX_SUBSCRIPTIONS = 10;

/**
 * Upserts on the endpoint or token: a device signed in as another user moves
 * to them. Keeps the user's MAX_SUBSCRIPTIONS most recently updated.
 */
export async function saveSubscription(userId: string, input: PushSubscriptionInput) {
  const row = input.kind === "web"
    ? { userId, kind: input.kind, endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth, environment: null, timeZone: input.timeZone }
    : { userId, kind: input.kind, endpoint: input.token, p256dh: null, auth: null, environment: input.environment, timeZone: input.timeZone };
  await db.insert(pushSubscriptions).values(row).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { ...row, updatedAt: new Date() } });
  const newest = db.select({ id: pushSubscriptions.id }).from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId)).orderBy(desc(pushSubscriptions.updatedAt)).limit(MAX_SUBSCRIPTIONS);
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), notInArray(pushSubscriptions.id, newest)));
}

export async function deleteSubscription(userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export function subscriptions(userId: string) {
  return db.select({
    id: pushSubscriptions.id, kind: pushSubscriptions.kind, endpoint: pushSubscriptions.endpoint,
    p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth, environment: pushSubscriptions.environment,
  }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
}

/** The zone of the user's most recently saved subscription. */
export async function latestPushZone(userId: string) {
  const [row] = await db.select({ timeZone: pushSubscriptions.timeZone }).from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId)).orderBy(desc(pushSubscriptions.updatedAt)).limit(1);
  return row?.timeZone ?? null;
}

export async function removeSubscription(id: string) {
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id));
}
