// Membership for the member badge: which number a user is (their place in sign-up
// order) and whether they're a founding member. Shared by /api/v1/account and the
// landing page's badge section.
import { and, count, eq, isNull, sql } from "drizzle-orm";
import { db } from "@todalo/db";
import { projects, user, userSettings } from "@todalo/db/schema";
import { isFoundingMember } from "./founders";
import { projectFits, type Plan } from "./plans";

export { FOUNDING_MEMBERS, isFoundingMember } from "./founders";

/** `plan` and `enforced` (whether Free's limits apply yet, PREMIUM_ENFORCED=1) drive the app's paywall. */
export type Membership = { number: number; since: string; founding: boolean; plan: Plan; enforced: boolean };

/** The launch switch for Free's limits: off until todalo can sell Pro. */
export const premiumEnforced = () => process.env.PREMIUM_ENFORCED === "1";

// ponytail: the number is counted from sign-up order, so a deleted account shifts later members down by one.
// Store it on the user row at sign-up if numbers must never change.
export async function membership(userId: string): Promise<Membership | null> {
  // One round trip (it is on the account read, the first request of a launch): the user's sign-up
  // time and how many signed up before or with them, as a correlated count.
  const [me] = await db.select({
    createdAt: user.createdAt,
    plan: userSettings.plan,
    n: sql<number>`(select count(*) from "user" as earlier where earlier.created_at < "user"."created_at" or (earlier.created_at = "user"."created_at" and earlier.id <= "user"."id"))`.mapWith(Number),
  }).from(user).leftJoin(userSettings, eq(userSettings.userId, user.id)).where(eq(user.id, userId));
  if (!me) return null;
  return { number: me.n, since: me.createdAt.toISOString(), founding: isFoundingMember(me.n), plan: me.plan ?? "free", enforced: premiumEnforced() };
}

/** Free holds FREE_PROJECTS active projects (archived ones don't count); always true until enforced. */
export async function projectAllowed(userId: string): Promise<boolean> {
  if (!premiumEnforced()) return true;
  const [[settings], [{ n }]] = await Promise.all([
    db.select({ plan: userSettings.plan }).from(userSettings).where(eq(userSettings.userId, userId)),
    db.select({ n: count() }).from(projects).where(and(eq(projects.userId, userId), isNull(projects.archivedAt))),
  ]);
  return projectFits(settings?.plan ?? "free", n, true);
}

/** The number the next person to sign up will get. */
export async function nextMemberNumber(): Promise<number> {
  const [{ n }] = await db.select({ n: count() }).from(user);
  return n + 1;
}
